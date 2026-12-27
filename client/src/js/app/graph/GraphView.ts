import { GraphEngine } from "./GraphEngine";
import { GraphFocus } from "./GraphFocus";
import type { GraphManager } from "./GraphManager";
import { GraphMap } from "./GraphMap";
import type { GraphScene } from "./GraphScene";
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
export class GraphView {
    // Called when the picture must be drawn again.
    onchange: () => void = () => {};

    readonly manager: GraphManager;

    nodes: SceneNode[] = [];
    lines: SceneLine[] = [];
    focused: string | null = null;
    steps: Steps = "all";

    #engine = new GraphEngine();
    #ring: Map<string, Point> | null = null;
    #map: GraphMap | null = null;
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
        if (this.#map) return this.#map.position(path);
        return this.#ring ? (this.#ring.get(path) ?? null) : this.#engine.position(path);
    }

    isMoving(): boolean {
        return !this.#map && !this.#ring && this.#engine.isMoving();
    }

    tick(): boolean {
        return !this.#map && !this.#ring && this.#engine.tick();
    }

    settle(): void {
        if (!this.#map && !this.#ring) this.#engine.settle();
    }

    // `slack` is how far from a dot or a line the pointer still counts.
    hit(x: number, y: number, slack = 8): GraphTarget | null {
        let found: string | null = null;
        let best = Infinity;
        const open = this.nodes.find((node) => node.island?.open);
        for (const node of this.nodes) {
            if (node === open) continue;
            const at = this.positionOf(node.path) as Point;
            const away = Math.hypot(at.x - x, at.y - y) - node.radius;
            if (away <= slack && away < best) [found, best] = [node.path, away];
        }
        if (found) return { kind: "node", path: found };

        let line: SceneLine | null = null;
        best = slack;
        for (const candidate of this.lines) {
            const a = this.positionOf(candidate.a) as Point;
            const b = this.positionOf(candidate.b) as Point;
            const [dx, dy] = [b.x - a.x, b.y - a.y];
            const length = dx * dx + dy * dy || 1;
            const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length));
            const away = Math.hypot(a.x + t * dx - x, a.y + t * dy - y);
            if (away <= best) [line, best] = [candidate, away];
        }
        if (line) return { kind: "line", a: line.a, b: line.b };
        const middle = open ? this.positionOf(open.path) : null;
        // What is in an open island comes before the island.
        return open && middle && Math.hypot(middle.x - x, middle.y - y) <= open.radius
            ? { kind: "node", path: open.path }
            : null;
    }

    // Moves a note with the pointer. `place` saves where it was left.
    hold(path: string, x: number, y: number): void {
        if (this.#map) this.#map.hold(path, { x, y });
        else if (this.#ring) this.#ring.set(path, { x, y });
        else this.#engine.hold(path, { x, y });
        this.onchange();
    }

    // A place in a picture of one note is not a place in the graph, so it is not saved.
    async place(path: string, x: number, y: number): Promise<void> {
        this.hold(path, x, y);
        if (this.#map) return this.manager.placeAll(this.#map.dropped(path));
        if (this.#ring) return;
        this.#engine.drop();
        await this.manager.place(path, x, y);
    }

    async release(path: string): Promise<void> {
        await this.manager.release(path);
    }

    tidy(): void {
        const map = this.#map;
        if (map) {
            // Without the present map, no place is known.
            this.#map = null;
            const places = map.places().map((node) => node.path);
            void this.manager.releaseAll([...places, ...map.savedDots()]);
            return;
        }
        this.#engine.tidy(this.manager.current(), this.manager.placed());
        this.onchange();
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
        this.onchange();
    }
}
