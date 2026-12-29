import type { PlacedNode } from "../../bindings";
import { GraphEngine } from "./GraphEngine";
import { GraphFocus } from "./GraphFocus";
import type { GraphManager } from "./GraphManager";
import { GraphMap } from "./GraphMap";
import type { Ground } from "./Ground";
import { GroundFit } from "./GroundFit";
import type { PictureView } from "./PictureView";
import type { GraphScene } from "./GraphScene";
import { GraphSway } from "./GraphSway";
import type { GraphTarget } from "./GraphTarget";
import type { Point } from "./Point";
import type { SceneLine } from "./SceneLine";
import type { SceneNode } from "./SceneNode";
import type { Steps } from "./Steps";

/**
 * What one graph picture shows and where: the whole repo, one level of its folders, or one note
 * with the notes near it.
 * Positions are in graph units, which the camera turns into pixels.
 */
export class GraphView implements PictureView {
    // Called when the picture must be drawn again.
    onchange: () => void = () => {};

    readonly manager: GraphManager;

    nodes: SceneNode[] = [];
    lines: SceneLine[] = [];
    focused: string | null = null;
    steps: Steps = "all";

    // The notebook whose circle is drawn around the notes.
    framed: string | null = null;
    // The circle around this graph, when the one who draws it is not this view.
    bound: Ground | null = null;

    #ground: { shape: string; ground: Ground } | null = null;
    #engine = new GraphEngine();
    #ring: Map<string, Point> | null = null;
    #map: GraphMap | null = null;
    // How the notes of a map or a ring move, and which picture it belongs to.
    #sway: GraphSway | null = null;
    #swayOf = "";
    #level = "";
    #open: string | null = null;
    #exact = false;
    #stop: () => void;

    constructor(manager: GraphManager, steps: Steps = "all") {
        this.manager = manager;
        this.steps = steps;
        this.#stop = manager.scene.subscribe((scene) => this.#show(scene));
    }

    focus(path: string | null, steps: Steps): void {
        this.focused = path;
        this.steps = steps;
        this.#show(this.manager.current());
    }

    // Shows one level of the folders, with at most one open island.
    showMap(path: string | null, level: string, open: string | null, exact = false): GraphMap {
        this.#exact = exact;
        this.#level = level;
        this.#open = open;
        this.focus(path, "map");
        return this.#map as GraphMap;
    }

    get grounds(): Ground[] | undefined {
        if (this.framed === null || this.nodes.length === 0) return undefined;
        const shape = `${this.steps}\n${GroundFit.shape(this.nodes)}`;
        if (this.#ground?.shape !== shape) {
            const fit = this.measure();
            const ground = GroundFit.ground(this.framed, fit.middle, fit.radius);
            this.#ground = { shape, ground };
        }
        return [this.#ground.ground];
    }

    shownPaths(): string[] {
        return this.nodes.map((node) => node.path).sort();
    }

    shownLines(): [string, string][] {
        return this.lines.map((line) => [line.a, line.b]);
    }

    node(path: string): SceneNode | null {
        return this.nodes.find((node) => node.path === path) ?? null;
    }

    positionOf(path: string): Point | null {
        const home = this.#homeOf(path);
        const at = this.#sway?.position(path);
        if (!home || !at || (at.x === home.x && at.y === home.y)) return home;
        const ground = this.bound ?? (this.framed === null ? null : this.#ground?.ground);
        return ground ? GroundFit.within(ground, this.node(path)?.radius ?? 0, at) : at;
    }

    // The room that the notes take. A map and a ring are measured where their notes rest.
    measure(): { middle: Point; radius: number } {
        if (!this.#map && !this.#ring) GroundFit.settle(() => this.tick());
        return GroundFit.of(this.nodes, (path) => this.#homeOf(path));
    }

    isMoving(): boolean {
        return this.#sway ? this.#sway.isMoving() : this.#engine.isMoving();
    }

    tick(): boolean {
        return this.#sway ? this.#sway.tick() : this.#engine.tick();
    }

    settle(): void {
        if (!this.#map && !this.#ring) this.#engine.settle();
    }

    // `slack` is how far from a dot or a line the pointer still counts.
    hit(x: number, y: number, slack = 8): GraphTarget | null {
        return GraphView.hitIn(this, x, y, slack);
    }

    static hitIn(
        picture: Pick<PictureView, "nodes" | "lines" | "positionOf">,
        x: number,
        y: number,
        slack: number,
    ): GraphTarget | null {
        let found: string | null = null;
        let best = Infinity;
        const open = picture.nodes.find((node) => node.island?.open);
        for (const node of picture.nodes) {
            if (node === open) continue;
            const at = picture.positionOf(node.path) as Point;
            const away = Math.hypot(at.x - x, at.y - y) - node.radius;
            if (away <= slack && away < best) [found, best] = [node.path, away];
        }
        if (found) return { kind: "node", path: found };

        let line: SceneLine | null = null;
        best = slack;
        for (const candidate of picture.lines) {
            const a = picture.positionOf(candidate.a) as Point;
            const b = picture.positionOf(candidate.b) as Point;
            const [dx, dy] = [b.x - a.x, b.y - a.y];
            const length = dx * dx + dy * dy || 1;
            const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length));
            const away = Math.hypot(a.x + t * dx - x, a.y + t * dy - y);
            if (away <= best) [line, best] = [candidate, away];
        }
        if (line) return { kind: "line", a: line.a, b: line.b };
        const middle = open ? picture.positionOf(open.path) : null;
        // What is in an open island comes before the island.
        return open && middle && Math.hypot(middle.x - x, middle.y - y) <= open.radius
            ? { kind: "node", path: open.path }
            : null;
    }

    // Moves a note with the pointer. `place` saves where it was left.
    hold(path: string, x: number, y: number): void {
        ({ x, y } = this.#within(path, { x, y }));
        if (this.#sway) this.#sway.hold(path, { x, y });
        else this.#engine.hold(path, { x, y });
        this.onchange();
    }

    // A place in a picture of one note is not a place in the graph, so it is not saved.
    async place(path: string, x: number, y: number): Promise<void> {
        ({ x, y } = this.#within(path, { x, y }));
        this.hold(path, x, y);
        const sway = this.#sway;
        if (sway) {
            const at = sway.position(path);
            // A note that a sync took away while it was held has no place.
            if (!at) return;
            sway.drop();
            const map = this.#map;
            if (!map) {
                this.#ring?.set(path, at);
                return this.#follow();
            }
            // A dot is saved from the middle of its circle, where that shows now.
            const circle = map.circleOf(path);
            const shift = circle === null ? null : this.#offset(circle);
            map.hold(path, { x: x - (shift?.x ?? 0), y: y - (shift?.y ?? 0) });
            return this.manager.placeAll(map.dropped(path));
        }
        this.#engine.drop();
        await this.manager.place(path, x, y);
    }

    putBack(path: string, at: Point): void {
        const home = this.#sway && this.#homeOf(path);
        if (home) {
            const circle = this.#map?.circleOf(path);
            const shift = circle ? this.#offset(circle) : { x: 0, y: 0 };
            this.#sway?.hold(path, { x: home.x + shift.x, y: home.y + shift.y });
            this.#sway?.drop();
        } else if (!this.#sway) {
            this.#engine.putBack(path, at, this.manager.placed().has(path));
        }
        this.onchange();
    }

    async release(path: string): Promise<void> {
        await this.manager.release(path);
    }

    // The map and all notes save their places apart, so one does not lose those of the other.
    reset(): PlacedNode[] {
        this.#ground = null;
        // The steps save no place. Their notes go back to the ring.
        if (this.#ring) {
            this.#sway = null;
            this.#show(this.manager.current());
            return [];
        }
        const map = this.#map;
        const placed = this.manager.placed();
        // A path of the map ends with a slash.
        const shown = map
            ? [...map.places().map((node) => node.path), ...map.savedDots()]
            : this.nodes.map((node) => node.path);
        const taken = shown.flatMap((path) => {
            const at = placed.get(path);
            return at ? [{ path, ...at }] : [];
        });
        // Without the present map, no place is known.
        this.#map = null;
        if (taken.length) void this.manager.releaseAll(taken.map((node) => node.path));
        else if (map) this.#show(this.manager.current());
        if (!map) {
            this.#engine.tidy(this.manager.current(), this.manager.placed());
            this.onchange();
        }
        return taken;
    }

    restore(places: PlacedNode[]): void {
        this.#ground = null;
        void this.manager.placeAll(places);
    }

    // Where a note rests.
    #homeOf(path: string): Point | null {
        if (this.#map) return this.#map.position(path);
        return this.#ring ? (this.#ring.get(path) ?? null) : this.#engine.position(path);
    }

    // How far a note is from where it rests.
    #offset(path: string): Point {
        const [at, home] = [this.#sway?.position(path), this.#homeOf(path)];
        return at && home ? { x: at.x - home.x, y: at.y - home.y } : { x: 0, y: 0 };
    }

    // Another picture starts at rest. The same one keeps what still moves.
    #follow(): void {
        const of = this.#map
            ? `map\n${this.#map.level}\n${this.#map.open}`
            : `${this.steps}\n${this.focused}`;
        if (!this.#sway || of !== this.#swayOf) this.#sway = new GraphSway();
        this.#swayOf = of;
        const places = this.nodes.map((node) => ({
            path: node.path,
            radius: node.radius,
            home: this.#homeOf(node.path) as Point,
            inside: this.#map?.circleOf(node.path) ?? undefined,
        }));
        this.#sway.sync(places, this.lines);
    }

    // A note does not leave the circle of its notebook.
    #within(path: string, at: Point): Point {
        const ground = this.grounds?.[0];
        return ground ? GroundFit.within(ground, this.node(path)?.radius ?? 0, at) : at;
    }

    destroy(): void {
        this.#stop();
    }

    #show(scene: GraphScene): void {
        if (this.steps === "map") {
            this.#ring = null;
            this.#map = this.manager.map(this.#level, this.#open, this.#map, this.#exact);
            this.nodes = this.#map.nodes;
            this.lines = this.#map.lines;
            // A note in a closed island cannot be marked.
            if (this.focused !== null && !this.node(this.focused)) this.focused = null;
            this.#follow();
            this.onchange();
            return;
        }
        this.#map = null;
        this.#engine.sync(scene, this.manager.placed());
        const focused = this.focused;
        const known = focused !== null && scene.nodes.some((node) => node.path === focused);
        if (focused === null || this.steps === "all") {
            this.#ring = null;
            this.nodes = scene.nodes;
            this.lines = scene.lines;
        } else {
            const ring = known
                ? new GraphFocus(focused, this.steps, scene.lines).positions
                : new Map<string, Point>();
            this.#ring = ring;
            this.nodes = scene.nodes.filter((node) => ring.has(node.path));
            this.lines = scene.lines.filter((line) => ring.has(line.a) && ring.has(line.b));
        }
        if (this.#ring) this.#follow();
        else this.#sway = null;
        this.onchange();
    }
}
