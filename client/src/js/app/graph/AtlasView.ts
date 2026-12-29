import type { PlacedNode } from "../../bindings";
import { AtlasKey } from "./AtlasKey";
import type { AtlasManager } from "./AtlasManager";
import { AtlasScene } from "./AtlasScene";
import type { AtlasSlot } from "./AtlasSlot";
import type { GraphTarget } from "./GraphTarget";
import { GraphView } from "./GraphView";
import type { Ground } from "./Ground";
import { GroundFit } from "./GroundFit";
import type { PictureView } from "./PictureView";
import type { Point } from "./Point";
import type { SceneLine } from "./SceneLine";
import type { SceneNode } from "./SceneNode";
import type { Steps } from "./Steps";

/** Several notebooks beside each other, each in its own circle. */
export class AtlasView implements PictureView {
    // The room between two circles.
    private static readonly GAP = 80;

    onchange: () => void = () => {};

    nodes: SceneNode[] = [];
    lines: SceneLine[] = [];
    grounds: Ground[] = [];
    focused: string | null = null;
    steps: Steps;

    #held: AtlasSlot[];
    // While several views take one change, they are put together once, at the end.
    #busy = false;

    constructor(source: AtlasManager, steps: Steps = "map") {
        this.steps = steps;
        this.#held = source.parts.map(({ id, manager }) => ({
            id,
            view: new GraphView(manager, steps),
            shape: null,
            middle: { x: 0, y: 0 },
            radius: GroundFit.LEAST,
            offset: { x: 0, y: 0 },
        }));
        for (const one of this.#held) one.view.onchange = () => this.#compose();
        this.#compose();
    }

    focus(path: string | null, steps: Steps): void {
        this.focused = path;
        this.steps = steps;
        this.#together((one) => one.view.focus(this.#local(one.id, path), steps));
    }

    showMap(path: string | null, level: string, open: string | null, exact = false) {
        this.focused = path;
        this.steps = "map";
        this.#together((one) => {
            one.view.showMap(this.#local(one.id, path), "", this.#local(one.id, open), exact);
        });
        const notes = this.#held.map((one) => one.view.manager.everything());
        return {
            nodes: this.nodes,
            lines: this.lines,
            level,
            open: this.nodes.find((node) => node.island?.open)?.path ?? null,
            notes: notes.reduce((sum, scene) => sum + scene.nodes.length, 0),
            links: notes.reduce((sum, scene) => sum + scene.lines.length, 0),
        };
    }

    node(path: string): SceneNode | null {
        return this.nodes.find((node) => node.path === path) ?? null;
    }

    positionOf(key: string): Point | null {
        const { id, path } = AtlasKey.split(key);
        const one = this.#held.find((held) => held.id === id);
        const at = one?.view.positionOf(path);
        return one && at ? { x: at.x + one.offset.x, y: at.y + one.offset.y } : null;
    }

    tick(): boolean {
        // Each view takes its step, also after one that still moves.
        return this.#held.map((one) => one.view.tick()).includes(true);
    }

    hit(x: number, y: number, slack = 8): GraphTarget | null {
        return GraphView.hitIn(this, x, y, slack);
    }

    hold(key: string, x: number, y: number): void {
        const found = this.#inside(key, x, y);
        found?.one.view.hold(found.path, found.x, found.y);
        this.onchange();
    }

    async place(key: string, x: number, y: number): Promise<void> {
        const found = this.#inside(key, x, y);
        await found?.one.view.place(found.path, found.x, found.y);
    }

    putBack(key: string, at: Point): void {
        const { id, path } = AtlasKey.split(key);
        const one = this.#held.find((held) => held.id === id);
        one?.view.putBack(path, { x: at.x - one.offset.x, y: at.y - one.offset.y });
        this.onchange();
    }

    async release(key: string): Promise<void> {
        const { id, path } = AtlasKey.split(key);
        await this.#held.find((one) => one.id === id)?.view.release(path);
    }

    // Only the notebooks that show.
    reset(): PlacedNode[] {
        const shown = this.#shown();
        for (const one of shown) one.shape = null;
        const taken: PlacedNode[] = [];
        this.#together((one) => {
            if (!shown.includes(one)) return;
            for (const node of one.view.reset()) {
                taken.push({ ...node, path: AtlasKey.of(one.id, node.path) });
            }
        });
        return taken;
    }

    // Each place goes back to its own notebook.
    restore(places: PlacedNode[]): void {
        const split = places.map((node) => ({ ...AtlasKey.split(node.path), node }));
        this.#together((one) => {
            const own = split.filter((place) => place.id === one.id);
            if (!own.length) return;
            // The circle is measured again around the places.
            one.shape = null;
            one.view.restore(own.map((place) => ({ ...place.node, path: place.path })));
        });
    }

    destroy(): void {
        for (const one of this.#held) {
            one.view.onchange = () => {};
            one.view.destroy();
        }
    }

    // The place in its own view, kept inside the circle of its notebook.
    #inside(key: string, x: number, y: number) {
        const { id, path } = AtlasKey.split(key);
        const one = this.#held.find((held) => held.id === id);
        const ground = this.grounds.find((held) => held.id === id);
        if (!one || !ground) return null;
        const at = GroundFit.within(ground, this.node(key)?.radius ?? 0, { x, y });
        return { one, path, x: at.x - one.offset.x, y: at.y - one.offset.y };
    }

    #local(id: string, key: string | null): string | null {
        if (key === null) return null;
        const split = AtlasKey.split(key);
        return split.id === id ? split.path : null;
    }

    // The notebooks that show: all, or the one of the note whose near notes show.
    #shown(): AtlasSlot[] {
        if (typeof this.steps !== "number" || this.focused === null) return this.#held;
        const { id } = AtlasKey.split(this.focused);
        return this.#held.filter((one) => one.id === id);
    }

    #together(change: (one: AtlasSlot) => void): void {
        this.#busy = true;
        try {
            this.#held.forEach(change);
        } finally {
            this.#busy = false;
        }
        this.#compose();
    }

    #compose(): void {
        if (this.#busy) return;
        const shown = this.#shown();
        for (const one of shown) {
            const shape = `${this.steps}\n${GroundFit.shape(one.view.nodes)}`;
            if (shape === one.shape) continue;
            one.shape = shape;
            const fit = one.view.measure();
            one.middle = fit.middle;
            one.radius = fit.radius;
        }
        this.#arrange(shown);
        this.nodes = shown.flatMap((one) =>
            one.view.nodes.map((node) => AtlasScene.node(one.id, node)),
        );
        this.lines = shown.flatMap((one) =>
            one.view.lines.map((line) => AtlasScene.line(one.id, line)),
        );
        // A note that the map has no more cannot be marked.
        if (this.steps === "map" && this.focused !== null && !this.node(this.focused)) {
            this.focused = null;
        }
        this.onchange();
    }

    // Two beside each other; three and four in two rows.
    #arrange(shown: AtlasSlot[]): void {
        const columns = shown.length <= 2 ? shown.length : 2;
        const rows: AtlasSlot[][] = [];
        shown.forEach((one, at) => (rows[Math.floor(at / columns)] ??= []).push(one));
        const gap = AtlasView.GAP;
        const widest = Array.from({ length: columns }, (_, column) =>
            Math.max(0, ...rows.map((row) => 2 * (row[column]?.radius ?? 0))),
        );
        const width = widest.reduce((sum, one) => sum + one + gap, -gap);
        let top = 0;
        this.grounds = [];
        for (const row of rows) {
            const height = Math.max(...row.map((one) => 2 * one.radius));
            let left = -width / 2;
            row.forEach((one, column) => {
                const center = { x: left + widest[column] / 2, y: top + height / 2 };
                left += widest[column] + gap;
                one.offset = {
                    x: center.x - one.middle.x,
                    y: center.y + GroundFit.HEAD / 2 - one.middle.y,
                };
                this.grounds.push({ id: one.id, center, radius: one.radius });
                // The same circle in the units of its view, to keep what swings inside it.
                one.view.bound = {
                    id: one.id,
                    center: { x: center.x - one.offset.x, y: center.y - one.offset.y },
                    radius: one.radius,
                };
            });
            top += height + gap;
        }
    }
}
