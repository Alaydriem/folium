// Lines `from` to `to` of the old text become lines `start` to `end` of the new one.
export interface LineChange {
    from: number;
    to: number;
    start: number;
    end: number;
}

/** The groups of lines that differ between two texts, with the lines that stayed between them. */
export class LineDiff {
    // Past this many lines that differ, all between the first and the last one count as one group.
    private static readonly LIMIT = 2000;

    static changes(before: readonly string[], after: readonly string[]): LineChange[] {
        const limit = Math.min(before.length, after.length);
        let head = 0;
        while (head < limit && before[head] === after[head]) head += 1;
        let tail = 0;
        while (
            tail < limit - head &&
            before[before.length - 1 - tail] === after[after.length - 1 - tail]
        ) {
            tail += 1;
        }
        const a = before.slice(head, before.length - tail);
        const b = after.slice(head, after.length - tail);
        if (a.length === 0 && b.length === 0) return [];
        const whole = [{ from: 0, to: a.length, start: 0, end: b.length }];
        const found = a.length && b.length ? (LineDiff.#walk(a, b) ?? whole) : whole;
        return found.map(({ from, to, start, end }) => ({
            from: from + head,
            to: to + head,
            start: start + head,
            end: end + head,
        }));
    }

    // The shortest list of removed and added lines, after Myers.
    static #walk(a: string[], b: string[]): LineChange[] | null {
        const max = Math.min(a.length + b.length, LineDiff.LIMIT);
        // The furthest line of `a` that each diagonal reaches, after each count of steps.
        const trace: Int32Array[] = [];
        const reach = new Int32Array(2 * max + 3);
        const mid = max + 1;
        for (let steps = 0; steps <= max; steps += 1) {
            for (let k = -steps; k <= steps; k += 2) {
                const down =
                    k === -steps || (k !== steps && reach[mid + k - 1] < reach[mid + k + 1]);
                let x = down ? reach[mid + k + 1] : reach[mid + k - 1] + 1;
                while (x < a.length && x - k < b.length && a[x] === b[x - k]) x += 1;
                reach[mid + k] = x;
                if (x >= a.length && x - k >= b.length) {
                    trace.push(reach.slice(mid - steps, mid + steps + 1));
                    return LineDiff.#back(trace, a.length, b.length);
                }
            }
            trace.push(reach.slice(mid - steps, mid + steps + 1));
        }
        return null;
    }

    static #back(trace: Int32Array[], x: number, y: number): LineChange[] {
        const found: LineChange[] = [];
        for (let steps = trace.length - 1; steps > 0; steps -= 1) {
            // The reach after one step less, with diagonal 0 in the middle.
            const last = trace[steps - 1];
            const before = (k: number) => last[k + steps - 1];
            const k = x - y;
            const down = k === -steps || (k !== steps && before(k - 1) < before(k + 1));
            const from = down ? before(k + 1) : before(k - 1);
            const start = from - (down ? k + 1 : k - 1);
            const step = down
                ? { from, to: from, start, end: start + 1 }
                : { from, to: from + 1, start, end: start };
            const next = found.at(-1);
            // Steps with no line between them are one group.
            if (next && next.from === step.to && next.start === step.end) {
                next.from = step.from;
                next.start = step.start;
            } else {
                found.push(step);
            }
            x = from;
            y = start;
        }
        return found.reverse();
    }
}
