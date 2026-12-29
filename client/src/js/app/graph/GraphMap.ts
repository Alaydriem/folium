import type { RepoLook } from "../RepoLook";
import { FolderLevel } from "./FolderLevel";
import { FolderPalette } from "./FolderPalette";
import type { GraphScene } from "./GraphScene";
import { MapLayout } from "./MapLayout";
import type { Point } from "./Point";
import type { SceneLine } from "./SceneLine";
import type { SceneNode } from "./SceneNode";

/**
 * One level of the folders: each folder is an island, and a note directly at the level is a dot.
 * At most one island is open and shows its notes. The path of an island ends with a slash.
 * A dot of an open island has its own place, from the middle of the island.
 */
export class GraphMap {
    // The room of one dot in an open island.
    private static readonly SPREAD = 44;

    readonly level: string;
    // The open island.
    readonly open: string | null;
    readonly nodes: SceneNode[] = [];
    readonly lines: SceneLine[];
    // All notes at the level and below, and the lines between them.
    readonly notes: number;
    readonly links: number;

    // Where each island and single note shows.
    #centers = new Map<string, Point>();
    // Where each of them is while no island is open. These are the places that are saved.
    #home: Map<string, Point>;
    // The places of this level that the repo has already.
    #kept = new Set<string>();
    // Where each dot of the open island is, from the middle of it.
    #inside = new Map<string, Point>();
    // How far each of these dots can go from the middle.
    #room = new Map<string, number>();
    // The number of folder names in the path of the open island.
    #depth = 0;
    // The saved dot places of the islands of this level.
    #saved: string[] = [];
    // How much farther out the others are while an island is open.
    #push = 0;

    constructor(
        scene: GraphScene,
        level: string,
        open: string | null,
        placed: Map<string, Point>,
        before: GraphMap | null,
        look?: RepoLook,
        exact = false,
    ) {
        const at = new FolderLevel(scene.nodes, level, exact);
        this.level = at.folder;
        const all = scene.nodes.filter((note) => at.holds(note));
        const palette = new FolderPalette(all, all, look);
        const own = GraphMap.#colorOf(this.level, scene.nodes, look);
        const color = (note: SceneNode) => ({
            ...note,
            color: note.folder === this.level ? own : palette.color(note.folder),
        });

        const closed: SceneNode[] = at.notes.map(color);
        for (const [folder, notes] of at.folders) {
            closed.push({
                path: `${folder}/`,
                title: folder.slice(folder.lastIndexOf("/") + 1),
                folder,
                links: notes.length,
                color: palette.color(folder),
                radius: GraphMap.radius(notes.length),
                island: {
                    count: notes.length,
                    open: false,
                    deep: new FolderLevel(notes, folder).folders.size > 0,
                },
            });
            for (const note of notes) {
                const key = GraphMap.#dotKey(note.path, GraphMap.#names(folder));
                if (placed.has(key)) this.#saved.push(key);
            }
        }
        const joined = GraphMap.#join(scene.lines, all, (note) => GraphMap.#place(at, note));
        const known = new Map(before?.level === this.level ? before.#home : []);
        for (const node of closed) {
            const saved = placed.get(GraphMap.key(node));
            if (!saved) continue;
            known.set(node.path, saved);
            this.#kept.add(GraphMap.key(node));
        }
        this.#centers = new MapLayout(closed, joined, known).places;
        this.#home = new Map(this.#centers);

        const island = closed.find((node) => node.island && node.path === open);
        this.open = island?.path ?? null;
        this.notes = all.length;
        const paths = new Set(all.map((note) => note.path));
        this.links = scene.lines.filter((line) => paths.has(line.a) && paths.has(line.b)).length;
        if (!island) {
            this.nodes = closed;
            this.lines = joined;
            return;
        }
        const notes = (at.folders.get(island.folder) as SceneNode[]).map(color);
        this.#depth = GraphMap.#names(island.folder);
        const radius = this.#spread(notes, placed);
        this.nodes = [
            ...closed.filter((node) => node !== island),
            { ...island, radius, island: { ...island.island!, open: true } },
            ...notes,
        ];
        this.#push = Math.max(0, radius - island.radius);
        const middle = this.#centers.get(island.path) as Point;
        for (const [path, center] of this.#centers) {
            if (path !== island.path) this.#centers.set(path, this.#moved(center, middle, 1));
        }
        this.lines = GraphMap.#join(scene.lines, all, (note) => {
            const place = GraphMap.#place(at, note);
            return place === island.path ? note.path : place;
        });
    }

    // The color that a folder has on the map one level up, so that its notes keep it inside.
    static #colorOf(folder: string, notes: SceneNode[], look?: RepoLook): string {
        if (folder === "") return FolderPalette.OTHER;
        const above = folder.slice(0, Math.max(0, folder.lastIndexOf("/")));
        const level = new FolderLevel(notes, above);
        const beside = notes.filter((note) => level.holds(note));
        return new FolderPalette(beside, beside, look).color(folder);
    }

    static radius(notes: number): number {
        return Math.min(150, 34 + 9 * Math.sqrt(notes));
    }

    // The path that a place on the map is saved with. A place in the whole graph has no slash.
    static key(node: SceneNode): string {
        return node.island ? node.path : `${node.path}/`;
    }

    static #names(folder: string): number {
        return folder.split("/").length;
    }

    // One note has its own place in each island that can hold it.
    static #dotKey(path: string, depth: number): string {
        return `${path}/${depth}/`;
    }

    static #within(offset: Point, room: number): Point {
        const far = Math.hypot(offset.x, offset.y);
        if (far <= room) return offset;
        return { x: (offset.x * room) / far, y: (offset.y * room) / far };
    }

    static #place(level: FolderLevel, note: SceneNode): string {
        const folder = level.folderOf(note);
        return folder === null ? note.path : `${folder}/`;
    }

    // One line for all links between two places.
    static #join(
        lines: SceneLine[],
        notes: SceneNode[],
        place: (note: SceneNode) => string,
    ): SceneLine[] {
        const places = new Map(notes.map((note) => [note.path, place(note)]));
        const joined = new Map<string, SceneLine>();
        for (const line of lines) {
            const [from, to] = [places.get(line.a), places.get(line.b)];
            if (from === undefined || to === undefined || from === to) continue;
            const [a, b] = from < to ? [from, to] : [to, from];
            const known = joined.get(`${a}\n${b}`);
            if (known) {
                known.links.push(...line.links);
                known.weight = (known.weight ?? 1) + 1;
            } else joined.set(`${a}\n${b}`, { a, b, links: [...line.links], weight: 1 });
        }
        return [...joined.values()];
    }

    // The most linked note is in the middle. Gives the radius of the island.
    #spread(notes: SceneNode[], placed: Map<string, Point>): number {
        const radius = GraphMap.SPREAD * (Math.sqrt(Math.max(1, notes.length - 1)) + 1);
        const order = [...notes].sort((a, b) => b.links - a.links || (a.path < b.path ? -1 : 1));
        order.forEach((note, index) => {
            const reach = GraphMap.SPREAD * Math.sqrt(index);
            const turn = index * 2.399963;
            const room = Math.max(0, radius - note.radius);
            const saved = placed.get(GraphMap.#dotKey(note.path, this.#depth));
            const spiral = { x: reach * Math.cos(turn), y: reach * Math.sin(turn) };
            this.#room.set(note.path, room);
            this.#inside.set(note.path, saved ? GraphMap.#within(saved, room) : spiral);
        });
        return radius;
    }

    // A place moved straight away from the open island, or back to it.
    #moved(place: Point, middle: Point, way: 1 | -1): Point {
        const [dx, dy] = [place.x - middle.x, place.y - middle.y];
        const far = Math.hypot(dx, dy);
        if (far === 0) return { x: middle.x + this.#push, y: middle.y };
        const next = Math.max(GraphMap.SPREAD, far + way * this.#push) / far;
        return { x: middle.x + dx * next, y: middle.y + dy * next };
    }

    position(path: string): Point | null {
        const inside = this.#inside.get(path);
        const center = this.#centers.get(inside ? (this.open as string) : path);
        if (!center) return null;
        return inside ? { x: center.x + inside.x, y: center.y + inside.y } : center;
    }

    // The open circle that holds a note, if it is a dot of it.
    circleOf(path: string): string | null {
        return this.#inside.has(path) ? this.open : null;
    }

    // A dot stays inside its island, which does not move.
    hold(path: string, at: Point): void {
        if (this.#inside.has(path)) {
            const middle = this.#centers.get(this.open as string) as Point;
            const offset = { x: at.x - middle.x, y: at.y - middle.y };
            this.#inside.set(path, GraphMap.#within(offset, this.#room.get(path) as number));
        } else if (this.#centers.has(path)) {
            this.#centers.set(path, at);
            const middle = this.open ? this.#centers.get(this.open) : undefined;
            const home = !middle || path === this.open ? at : this.#moved(at, middle, -1);
            this.#home.set(path, home);
        }
    }

    // What to save after `path` was moved: its place, and those that the repo does not have yet.
    dropped(path: string): { path: string; x: number; y: number }[] {
        const offset = this.#inside.get(path);
        if (!offset) {
            const moved = this.nodes.find((node) => node.path === path);
            const key = moved && GraphMap.key(moved);
            return this.places().filter((one) => one.path === key || !this.#kept.has(one.path));
        }
        return [{ path: GraphMap.#dotKey(path, this.#depth), ...offset }];
    }

    savedDots(): string[] {
        return [...this.#saved];
    }

    // What to save: all places of the level, so that a place that nobody moved stays too.
    places(): { path: string; x: number; y: number }[] {
        return this.nodes.flatMap((node) => {
            const at = this.#home.get(node.path);
            return at ? [{ path: GraphMap.key(node), ...at }] : [];
        });
    }
}
