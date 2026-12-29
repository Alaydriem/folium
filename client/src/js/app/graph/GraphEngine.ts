import {
    forceCollide,
    forceLink,
    forceManyBody,
    forceSimulation,
    forceX,
    forceY,
    type Simulation,
} from "d3-force";
import { FolderPalette } from "./FolderPalette";
import type { GraphScene } from "./GraphScene";
import type { Point } from "./Point";
import type { SimLink } from "./SimLink";
import type { SimNode } from "./SimNode";

/**
 * The automatic layout. Linked notes pull together and each top folder has its own side. A
 * placed note does not move. The same notes give the same layout.
 */
export class GraphEngine {
    #nodes = new Map<string, SimNode>();
    #simulation: Simulation<SimNode, undefined> | null = null;
    #shape = "";

    // The first layout is worked out before it shows, for this many milliseconds at most.
    static readonly UNSEEN = 200;
    // How much speed a note loses in each step. A high value stops the swinging.
    static readonly DRAG = 0.65;
    // Only the notes near a held one move at this strength.
    static readonly NUDGE = 0.03;

    sync(scene: GraphScene, placed: Map<string, Point>): void {
        const anchors = this.#anchors(scene);
        const before = this.#nodes;
        const nodes = new Map<string, SimNode>();
        let freed = false;
        scene.nodes.forEach((note, index) => {
            const old = before.get(note.path);
            const fixed = placed.get(note.path);
            const anchor = anchors.get(FolderPalette.top(note.folder)) as Point;
            // A spiral around the folder, so that no two notes start on one point.
            const turn = index * 2.399963;
            const reach = 12 * Math.sqrt(index + 1);
            const start = old ?? {
                x: anchor.x + reach * Math.cos(turn),
                y: anchor.y + reach * Math.sin(turn),
            };
            if (old?.fx != null && !fixed) freed = true;
            nodes.set(note.path, {
                path: note.path,
                radius: note.radius,
                anchor,
                x: fixed?.x ?? start.x,
                y: fixed?.y ?? start.y,
                vx: 0,
                vy: 0,
                fx: fixed?.x ?? null,
                fy: fixed?.y ?? null,
            });
        });
        this.#nodes = nodes;

        const shape = JSON.stringify([
            [...nodes.keys()],
            scene.lines.map((line) => [line.a, line.b]),
        ]);
        const changed = shape !== this.#shape;
        this.#shape = shape;
        const alpha = before.size === 0 ? 1 : changed || freed ? 0.15 : this.alpha();

        const links = forceLink<SimNode, SimLink>(
            scene.lines.map((line) => ({ source: line.a, target: line.b })),
        )
            .id((node) => node.path)
            .distance(155);
        // A line to another folder pulls less, so that each folder stays together.
        const usual = links.strength();
        links.strength((link, index, all) => {
            const [from, to] = [link.source as SimNode, link.target as SimNode];
            return usual(link, index, all) * (from.anchor === to.anchor ? 1 : 0.25);
        });

        this.#simulation = forceSimulation<SimNode>([...nodes.values()])
            .force("link", links)
            .force("charge", forceManyBody<SimNode>().strength(-520).distanceMax(700))
            .force(
                "collide",
                forceCollide<SimNode>((node) => node.radius + 46),
            )
            .force("x", forceX<SimNode>((node) => node.anchor.x).strength(0.1))
            .force("y", forceY<SimNode>((node) => node.anchor.y).strength(0.15))
            .velocityDecay(GraphEngine.DRAG)
            .alpha(alpha)
            .stop();
        if (before.size === 0) this.#work();
    }

    #work(): void {
        const end = performance.now() + GraphEngine.UNSEEN;
        while (performance.now() < end && this.tick());
    }

    alpha(): number {
        return this.#simulation?.alpha() ?? 0;
    }

    isMoving(): boolean {
        const simulation = this.#simulation;
        if (!simulation) return false;
        return Math.max(simulation.alpha(), simulation.alphaTarget()) >= simulation.alphaMin();
    }

    tick(): boolean {
        if (!this.isMoving()) return false;
        this.#simulation?.tick();
        return true;
    }

    settle(): void {
        for (let step = 0; step < 600 && this.tick(); step++);
    }

    position(path: string): Point | null {
        const node = this.#nodes.get(path);
        return node ? { x: node.x, y: node.y } : null;
    }

    // The other notes make room while one note is held.
    hold(path: string, at: Point): void {
        const node = this.#nodes.get(path);
        if (!node) return;
        node.x = node.fx = at.x;
        node.y = node.fy = at.y;
        this.#simulation?.alphaTarget(GraphEngine.NUDGE);
        if (this.alpha() < GraphEngine.NUDGE) this.#simulation?.alpha(GraphEngine.NUDGE);
    }

    drop(): void {
        this.#simulation?.alphaTarget(0);
    }

    // Undoes a hold. A note that is not placed is free to move again.
    putBack(path: string, at: Point, placed: boolean): void {
        const node = this.#nodes.get(path);
        if (!node) return;
        node.x = at.x;
        node.y = at.y;
        node.fx = placed ? at.x : null;
        node.fy = placed ? at.y : null;
        this.drop();
    }

    // Gives up the places of all notes that are not placed, and lays them out again.
    tidy(scene: GraphScene, placed: Map<string, Point>): void {
        this.#nodes = new Map();
        this.sync(scene, placed);
    }

    // The largest folder is in the middle and the others are around it.
    #anchors(scene: GraphScene): Map<string, Point> {
        const reach = 46 * Math.sqrt(scene.nodes.length);
        const angles = [-0.6, 0.7, 2.6, -2.3, 0, 1.8, -1.5, 3.1];
        const anchors = new Map<string, Point>();
        scene.palette.folders().forEach((folder, index) => {
            const angle = angles[(index - 1) % angles.length];
            anchors.set(
                folder,
                index === 0
                    ? { x: 0, y: 0 }
                    : { x: 1.4 * reach * Math.cos(angle), y: reach * Math.sin(angle) },
            );
        });
        return anchors;
    }
}
