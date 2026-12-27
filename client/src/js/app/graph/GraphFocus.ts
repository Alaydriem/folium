import type { Point } from "./Point";
import type { SceneLine } from "./SceneLine";

/** One note in the middle, the notes one step away in a ring and two steps in a wider one. */
export class GraphFocus {
    readonly positions = new Map<string, Point>();

    constructor(path: string, steps: 1 | 2, lines: SceneLine[]) {
        const near = new Map<string, string[]>();
        for (const line of lines) {
            near.set(line.a, [...(near.get(line.a) ?? []), line.b]);
            near.set(line.b, [...(near.get(line.b) ?? []), line.a]);
        }
        this.positions.set(path, { x: 0, y: 0 });
        let ring = [path];
        let radius = 0;
        for (let step = 1; step <= steps; step++) {
            const next = new Set<string>();
            for (const from of ring) {
                for (const to of [...(near.get(from) ?? [])].sort()) {
                    if (!this.positions.has(to)) next.add(to);
                }
            }
            ring = [...next];
            radius = Math.max(radius + 210, (ring.length * 100) / (2 * Math.PI));
            ring.forEach((note, index) => {
                const angle = -Math.PI / 2 + ((index + (step - 1) / 2) * 2 * Math.PI) / ring.length;
                this.positions.set(note, {
                    x: radius * Math.cos(angle),
                    y: radius * Math.sin(angle),
                });
            });
        }
    }
}
