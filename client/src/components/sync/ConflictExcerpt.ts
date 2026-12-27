import type { Excerpt } from "./Excerpt";
import type { ExcerptPart } from "./ExcerptPart";

export class ConflictExcerpt {
    private static readonly LINES = 6;
    // Past this many cells, the two changed parts are shown whole.
    private static readonly CELLS = 1_000_000;

    static of(mine: string, other: string): Excerpt {
        const [a, b] = ConflictExcerpt.differing(
            ConflictExcerpt.lines(mine),
            ConflictExcerpt.lines(other),
        );
        const shownA = a.slice(0, ConflictExcerpt.LINES);
        const shownB = b.slice(0, ConflictExcerpt.LINES);
        return {
            mine: shownA.map((line, at) => ConflictExcerpt.mark(line, shownB[at])),
            other: shownB.map((line, at) => ConflictExcerpt.mark(line, shownA[at])),
            more: a.length > shownA.length || b.length > shownB.length,
        };
    }

    private static lines(text: string): string[] {
        return text.split(/\r?\n/);
    }

    // The lines outside the longest run of lines that both sides have, in order.
    private static differing(a: string[], b: string[]): [string[], string[]] {
        let start = 0;
        while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
        let endA = a.length;
        let endB = b.length;
        while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
            endA -= 1;
            endB -= 1;
        }
        const left = a.slice(start, endA);
        const right = b.slice(start, endB);
        const wanted = (line: string) => line.trim() !== "";
        if (left.length * right.length > ConflictExcerpt.CELLS) {
            return [left.filter(wanted), right.filter(wanted)];
        }
        const same = Array.from({ length: left.length + 1 }, () =>
            new Array<number>(right.length + 1).fill(0),
        );
        for (let i = left.length - 1; i >= 0; i -= 1) {
            for (let j = right.length - 1; j >= 0; j -= 1) {
                same[i][j] =
                    left[i] === right[j]
                        ? same[i + 1][j + 1] + 1
                        : Math.max(same[i + 1][j], same[i][j + 1]);
            }
        }
        const onlyLeft: string[] = [];
        const onlyRight: string[] = [];
        let i = 0;
        let j = 0;
        while (i < left.length || j < right.length) {
            if (i < left.length && j < right.length && left[i] === right[j]) {
                i += 1;
                j += 1;
            } else if (j >= right.length || (i < left.length && same[i + 1][j] >= same[i][j + 1])) {
                onlyLeft.push(left[i]);
                i += 1;
            } else {
                onlyRight.push(right[j]);
                j += 1;
            }
        }
        return [onlyLeft.filter(wanted), onlyRight.filter(wanted)];
    }

    // Marks the words between the start and the end that `line` shares with `against`.
    private static mark(line: string, against: string | undefined): ExcerptPart[] {
        const words = (text: string) => text.match(/\s+|[^\s]+/g) ?? [];
        const own = words(line);
        const theirs = words(against ?? "");
        let start = 0;
        while (start < own.length && own[start] === theirs[start]) start += 1;
        let end = 0;
        while (
            end < own.length - start &&
            end < theirs.length - start &&
            own[own.length - 1 - end] === theirs[theirs.length - 1 - end]
        ) {
            end += 1;
        }
        return [
            { text: own.slice(0, start).join(""), found: false },
            { text: own.slice(start, own.length - end).join(""), found: true },
            { text: own.slice(own.length - end).join(""), found: false },
        ].filter((part) => part.text !== "");
    }
}
