import {
    forceCollide,
    forceLink,
    forceSimulation,
    type Simulation,
    type SimulationLinkDatum,
} from "d3-force";
import type { Point } from "./Point";
import type { SceneLine } from "./SceneLine";
import type { SwayNode } from "./SwayNode";
import type { SwayPlace } from "./SwayPlace";

/**
 * How the notes of a map or a ring give way to a held one. Each note has a home, where it
 * rests. This says only where a note is drawn now: the homes are never changed from here.
 */
export class GraphSway {
    // The pull of a home, and of a line, in each step.
    static readonly PULL = 0.2;
    static readonly LINK = 0.09;
    // High enough that a note comes back with no swing to the other side.
    static readonly DRAG = 0.65;
    // A note this near to its place, and this slow, is there.
    static readonly REST = 0.1;
    // After this many steps the picture is at rest, whatever the forces say.
    static readonly LIMIT = 90;
    // The room that a note keeps around it, if the homes leave it that much.
    private static readonly PAD = 12;
    // A home that moves less than this is the same home.
    private static readonly SAME = 0.5;

    #nodes = new Map<string, SwayNode>();
    #simulation: Simulation<SwayNode, undefined> | null = null;
    #held: string | null = null;
    #moving = false;
    #steps = 0;

    // A note keeps its place and speed, unless its home is a new one.
    sync(places: SwayPlace[], lines: SceneLine[]): void {
        const before = this.#nodes;
        const nodes = new Map<string, SwayNode>();
        for (const place of places) {
            const old = before.get(place.path);
            const held = place.path === this.#held;
            const same =
                old &&
                Math.hypot(place.home.x - old.home.x, place.home.y - old.home.y) < GraphSway.SAME;
            const kept = old && (held || same) ? old : null;
            nodes.set(place.path, {
                ...place,
                room: 0,
                x: kept?.x ?? place.home.x,
                y: kept?.y ?? place.home.y,
                vx: kept?.vx ?? 0,
                vy: kept?.vy ?? 0,
                fx: held ? old?.x : null,
                fy: held ? old?.y : null,
            });
        }
        this.#nodes = nodes;
        if (this.#held !== null && !nodes.has(this.#held)) this.#held = null;
        this.#build(lines);
        this.#steps = 0;
        this.#moving = this.#held !== null || !this.#atRest();
    }

    hold(path: string, at: Point): void {
        const node = this.#nodes.get(path);
        if (!node) return;
        const to = this.#kept(node, at);
        const [dx, dy] = [to.x - node.x, to.y - node.y];
        node.x = node.fx = to.x;
        node.y = node.fy = to.y;
        this.#carry(path, dx, dy);
        this.#held = path;
        this.#moving = true;
        this.#steps = 0;
    }

    drop(): void {
        const node = this.#held === null ? null : this.#nodes.get(this.#held);
        if (!node) return;
        node.fx = node.fy = null;
        node.vx = node.vy = 0;
        this.#held = null;
        this.#moving = true;
        this.#steps = 0;
    }

    isMoving(): boolean {
        return this.#moving;
    }

    tick(): boolean {
        if (!this.#moving) return false;
        const before = new Map(
            [...this.#nodes.values()].map((node) => [node.path, { x: node.x, y: node.y }]),
        );
        this.#simulation?.tick();
        // A dot rides with its circle, and does not leave it.
        for (const node of this.#nodes.values()) {
            const circle = node.inside === undefined ? null : this.#nodes.get(node.inside);
            if (!circle || node.path === this.#held) continue;
            const was = before.get(circle.path) as Point;
            node.x += circle.x - was.x;
            node.y += circle.y - was.y;
            const at = this.#kept(node, node);
            if (at !== node) [node.x, node.y, node.vx, node.vy] = [at.x, at.y, 0, 0];
        }
        this.#steps++;
        const still = [...this.#nodes.values()].every(
            (node) => Math.hypot(node.vx, node.vy) < GraphSway.REST,
        );
        if (this.#held !== null) {
            // A held note that does not move leaves nothing more to draw.
            this.#moving = !still && this.#steps < GraphSway.LIMIT;
        } else if ((still && this.#atRest()) || this.#steps >= GraphSway.LIMIT) {
            this.#home();
        }
        return true;
    }

    position(path: string): Point | null {
        const node = this.#nodes.get(path);
        return node ? { x: node.x, y: node.y } : null;
    }

    // Where a note is pulled to: its home, moved as far as its circle is from its own.
    #target(node: SwayNode): Point {
        const circle = node.inside === undefined ? null : this.#nodes.get(node.inside);
        if (!circle) return node.home;
        return {
            x: node.home.x + circle.x - circle.home.x,
            y: node.home.y + circle.y - circle.home.y,
        };
    }

    // The nearest place in its circle. The same object when it is in it already.
    #kept(node: SwayNode, at: Point): Point {
        const circle = node.inside === undefined ? null : this.#nodes.get(node.inside);
        if (!circle) return at;
        const room = Math.max(0, circle.radius - node.radius);
        const [dx, dy] = [at.x - circle.x, at.y - circle.y];
        const far = Math.hypot(dx, dy);
        if (far <= room + 0.001) return at;
        return { x: circle.x + (dx * room) / far, y: circle.y + (dy * room) / far };
    }

    #carry(circle: string, dx: number, dy: number): void {
        for (const node of this.#nodes.values()) {
            if (node.inside !== circle) continue;
            node.x += dx;
            node.y += dy;
        }
    }

    #atRest(): boolean {
        return [...this.#nodes.values()].every((node) => {
            const to = this.#target(node);
            return Math.hypot(node.x - to.x, node.y - to.y) < GraphSway.REST;
        });
    }

    #home(): void {
        for (const node of this.#nodes.values()) {
            node.x = node.home.x;
            node.y = node.home.y;
            node.vx = node.vy = 0;
        }
        this.#moving = false;
    }

    #build(lines: SceneLine[]): void {
        const nodes = [...this.#nodes.values()];
        const degree = new Map<string, number>();
        const known = lines.filter((line) => this.#nodes.has(line.a) && this.#nodes.has(line.b));
        for (const { a, b } of known) {
            degree.set(a, (degree.get(a) ?? 0) + 1);
            degree.set(b, (degree.get(b) ?? 0) + 1);
        }
        const links = forceLink<SwayNode, SimulationLinkDatum<SwayNode>>(
            known.map((line) => ({ source: line.a, target: line.b })),
        )
            .id((node) => node.path)
            .distance((link) => {
                const [from, to] = [link.source as SwayNode, link.target as SwayNode];
                return Math.hypot(from.home.x - to.home.x, from.home.y - to.home.y);
            })
            // A note with many lines is not pulled harder for it.
            .strength((link) => {
                const [from, to] = [link.source as SwayNode, link.target as SwayNode];
                return GraphSway.LINK / Math.min(degree.get(from.path)!, degree.get(to.path)!);
            });

        // The strength does not fade, so that a note reaches its home.
        const simulation = forceSimulation<SwayNode>(nodes)
            .alpha(1)
            .alphaDecay(0)
            .velocityDecay(GraphSway.DRAG)
            .force("link", links)
            .force("home", () => {
                for (const node of nodes) {
                    // The held note stays where it is, so the others must not see it move.
                    if (node.fx != null) {
                        node.vx = node.vy = 0;
                        continue;
                    }
                    const to = this.#target(node);
                    node.vx += (to.x - node.x) * GraphSway.PULL;
                    node.vy += (to.y - node.y) * GraphSway.PULL;
                }
            })
            .stop();

        // The dots of an open circle lie on it, so each group gets out of its own way only.
        const groups = new Map<string, SwayNode[]>();
        for (const node of nodes) {
            const name = node.inside ?? "";
            const group = groups.get(name);
            if (group) group.push(node);
            else groups.set(name, [node]);
        }
        for (const [name, group] of groups) {
            GraphSway.#roomy(group);
            const collide = forceCollide<SwayNode>((node) => node.room);
            collide.initialize?.(group, Math.random);
            simulation.force(`collide ${name}`, (alpha) => collide(alpha));
        }
        this.#simulation = simulation;
    }

    // No two notes need more room than their homes are apart, so that rest is at the homes.
    static #roomy(group: SwayNode[]): void {
        let most = 0;
        for (const node of group) {
            node.room = node.radius + GraphSway.PAD;
            most = Math.max(most, node.room);
        }
        const across = [...group].sort((a, b) => a.home.x - b.home.x);
        const room = new Map(across.map((node) => [node, node.room]));
        for (let at = 0; at < across.length; at++) {
            const a = across[at];
            for (let next = at + 1; next < across.length; next++) {
                const b = across[next];
                if (b.home.x - a.home.x >= room.get(a)! + most) break;
                const apart = Math.hypot(a.home.x - b.home.x, a.home.y - b.home.y);
                const [wa, wb] = [room.get(a)!, room.get(b)!];
                const share = apart / (wa + wb);
                a.room = Math.min(a.room, wa * share);
                b.room = Math.min(b.room, wb * share);
            }
        }
    }
}
