import type { Ground } from "./Ground";
import type { Point } from "./Point";
import type { SceneNode } from "./SceneNode";

/** The circle that holds the notes of one notebook, with room for its name on the top. */
export class GroundFit {
    // Room around the outer notes for their names.
    private static readonly PAD = 40;
    // Room for the name of the notebook and its folders.
    static readonly HEAD = 80;
    static readonly LEAST = 170;
    // How long a layout can work before its circle is measured.
    private static readonly SETTLE = 400;

    // The middle of the notes, and the radius of the circle. The notes sit below its middle.
    static of(
        nodes: SceneNode[],
        positionOf: (path: string) => Point | null,
    ): { middle: Point; radius: number } {
        const places = nodes.flatMap((node) => {
            const at = positionOf(node.path);
            return at ? [{ ...at, radius: node.radius }] : [];
        });
        if (!places.length) return { middle: { x: 0, y: 0 }, radius: GroundFit.LEAST };
        const xs = places.flatMap((one) => [one.x - one.radius, one.x + one.radius]);
        const ys = places.flatMap((one) => [one.y - one.radius, one.y + one.radius]);
        const middle = {
            x: (Math.min(...xs) + Math.max(...xs)) / 2,
            y: (Math.min(...ys) + Math.max(...ys)) / 2,
        };
        const far = Math.max(
            ...places.map((one) => Math.hypot(one.x - middle.x, one.y - middle.y) + one.radius),
        );
        return { middle, radius: Math.max(GroundFit.LEAST, far + GroundFit.PAD + GroundFit.HEAD) };
    }

    // The nearest place where a note of this size is inside the circle.
    static within(ground: Ground, size: number, at: Point): Point {
        const room = Math.max(0, ground.radius - size);
        const [dx, dy] = [at.x - ground.center.x, at.y - ground.center.y];
        const part = Math.min(1, room / (Math.hypot(dx, dy) || 1));
        return { x: ground.center.x + dx * part, y: ground.center.y + dy * part };
    }

    // Changes when the circle has to be measured again. A moved note does not change it.
    static shape(nodes: SceneNode[]): string {
        return nodes.map((node) => `${node.path} ${node.radius}`).join("\n");
    }

    static settle(tick: () => boolean): void {
        const end = performance.now() + GroundFit.SETTLE;
        while (performance.now() < end && tick());
    }

    static ground(id: string, middle: Point, radius: number): Ground {
        return { id, center: { x: middle.x, y: middle.y - GroundFit.HEAD / 2 }, radius };
    }
}
