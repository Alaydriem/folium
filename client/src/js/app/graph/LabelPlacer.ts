import type { LabelBox } from "./LabelBox";

/** Picks the names that show, so that no two overlap. The most linked note goes first. */
export class LabelPlacer {
    static readonly CELL = 80;

    place(boxes: LabelBox[]): Set<string> {
        const taken = new Map<number, LabelBox[]>();
        const shown = new Set<string>();
        const order = [...boxes].sort((a, b) => b.links - a.links || (a.path < b.path ? -1 : 1));
        for (const box of order) {
            const keys = this.#cells(box);
            if (keys.some((key) => taken.get(key)?.some((other) => this.#overlap(box, other)))) {
                continue;
            }
            shown.add(box.path);
            for (const key of keys) {
                const cell = taken.get(key);
                if (cell) cell.push(box);
                else taken.set(key, [box]);
            }
        }
        return shown;
    }

    #cells(box: LabelBox): number[] {
        const keys: number[] = [];
        const cell = LabelPlacer.CELL;
        const right = Math.floor((box.left + box.width) / cell);
        const bottom = Math.floor((box.top + box.height) / cell);
        for (let x = Math.floor(box.left / cell); x <= right; x++) {
            for (let y = Math.floor(box.top / cell); y <= bottom; y++) {
                keys.push(x * 100003 + y);
            }
        }
        return keys;
    }

    #overlap(a: LabelBox, b: LabelBox): boolean {
        return (
            a.left < b.left + b.width &&
            b.left < a.left + a.width &&
            a.top < b.top + b.height &&
            b.top < a.top + a.height
        );
    }
}
