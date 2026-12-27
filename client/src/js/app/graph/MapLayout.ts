import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";
import type { Point } from "./Point";
import type { SceneLine } from "./SceneLine";
import type { SceneNode } from "./SceneNode";
import type { SimLink } from "./SimLink";
import type { SimNode } from "./SimNode";

/**
 * The places of the closed islands and single notes of one level. A known place stays, and the
 * same notes give the same layout.
 */
export class MapLayout {
    // The room between two places.
    static readonly GAP = 36;
    static readonly STEPS = 300;
    // A level with many notes takes fewer steps, so that it shows without a wait.
    static readonly WORK = 60_000;

    readonly places = new Map<string, Point>();

    constructor(nodes: SceneNode[], lines: SceneLine[], known: Map<string, Point>) {
        // The largest starts in the middle.
        const order = [...nodes].sort(
            (a, b) => b.radius - a.radius || b.links - a.links || (a.path < b.path ? -1 : 1),
        );
        const middle: Point = { x: 0, y: 0 };
        let area = 0;
        const all = order.map((node, index): SimNode => {
            const fixed = known.get(node.path);
            area += (node.radius + MapLayout.GAP) ** 2;
            const turn = index * 2.399963;
            const reach = index === 0 ? 0 : Math.sqrt(area);
            const at = fixed ?? { x: reach * Math.cos(turn), y: reach * Math.sin(turn) };
            return {
                path: node.path,
                radius: node.radius,
                anchor: middle,
                x: at.x,
                y: at.y,
                fx: fixed?.x ?? null,
                fy: fixed?.y ?? null,
            };
        });
        if (all.some((node) => node.fx == null)) this.#work(all, lines);
        for (const { path, x, y } of all) this.places.set(path, { x, y });
    }

    #work(nodes: SimNode[], lines: SceneLine[]): void {
        const links = forceLink<SimNode, SimLink>(
            lines.map((line) => ({ source: line.a, target: line.b })),
        )
            .id((node) => node.path)
            .distance((link) => {
                const [from, to] = [link.source as SimNode, link.target as SimNode];
                return from.radius + to.radius + 90;
            });
        const simulation = forceSimulation<SimNode>(nodes)
            .force("link", links)
            .force(
                "charge",
                forceManyBody<SimNode>().strength((node) => -60 - 12 * node.radius),
            )
            .force(
                "collide",
                forceCollide<SimNode>((node) => node.radius + MapLayout.GAP / 2).iterations(3),
            )
            .force("x", forceX<SimNode>(0).strength(0.05))
            .force("y", forceY<SimNode>(0).strength(0.08))
            .stop();
        const steps = Math.min(MapLayout.STEPS, Math.ceil(MapLayout.WORK / nodes.length));
        simulation.alphaDecay(1 - 0.001 ** (1 / steps)).tick(steps);
    }
}
