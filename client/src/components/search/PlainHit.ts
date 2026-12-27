import type { SearchHit } from "../../js/bindings";

/** A result line without the signs of Markdown, as the editor shows it, with its marks moved. */
export class PlainHit {
    // Pairs of signs around words. The words are the group.
    private static readonly PAIRS = [
        /\*\*(.+?)\*\*/dg,
        /__(.+?)__/dg,
        /~~(.+?)~~/dg,
        /==(.+?)==/dg,
        /`([^`]+)`/dg,
        /(?<!\*)\*(?![\s*])([^*]*[^\s*])\*(?!\*)/dg,
        /(?<![\p{L}\p{N}_])_(?![\s_])([^_]*[^\s_])_(?![\p{L}\p{N}_])/dgu,
    ];
    private static readonly START = /^\s*(?:#{1,6}\s+|>\s*|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/;
    private static readonly WIKI_LINK = /!?\[\[([^\[\]\n]+)\]\]/g;
    private static readonly LINK = /!?\[([^\]]*)\]\(([^)]*)\)/g;

    static of(hit: SearchHit): SearchHit {
        const line = hit.excerpt;
        const kept = new Array<boolean>(line.length).fill(true);
        const hide = (from: number, to: number) => kept.fill(false, from, to);
        const found = (from: number, to: number) =>
            hit.ranges.some(([start, end]) => start < to && end > from);

        hide(0, PlainHit.START.exec(line)?.[0].length ?? 0);
        // Signs inside a link belong to a name or an address.
        let rest = line;
        const blank = (from: number, length: number) =>
            (rest = rest.slice(0, from) + "x".repeat(length) + rest.slice(from + length));

        for (const match of line.matchAll(PlainHit.WIKI_LINK)) {
            const inner = match.index + match[0].indexOf("[[") + 2;
            const end = inner + match[1].length;
            const pipe = match[1].indexOf("|");
            const target = pipe < 0 ? end : inner + pipe;
            const label =
                pipe < 0 ? inner + match[1].lastIndexOf("/") + 1 : Math.min(target + 1, end);
            const before = pipe < 0 ? label : end;
            hide(match.index, inner);
            hide(end, end + 2);
            // A match that only the hidden part holds shows the whole path.
            const hidden = pipe < 0 ? found(inner, before) : found(inner, target);
            if (hidden && !found(label, end)) hide(target, end);
            else hide(inner, label);
            blank(match.index, match[0].length);
        }
        for (const match of line.matchAll(PlainHit.LINK)) {
            const label = match.index + match[0].indexOf("[") + 1;
            const end = label + match[1].length;
            const address = end + 2;
            const close = match.index + match[0].length - 1;
            hide(match.index, label);
            hide(close, close + 1);
            if (found(address, close) && !found(label, end)) hide(label, address);
            else hide(end, close);
            blank(match.index, match[0].length);
        }
        for (const pattern of PlainHit.PAIRS) {
            for (const match of rest.matchAll(pattern)) {
                const [from, to] = match.indices![1]!;
                hide(match.index, from);
                hide(to, match.index + match[0].length);
            }
        }

        // For each place in the line, how many kept characters come before it.
        const at = [0];
        kept.forEach((keep, index) => at.push(at[index] + (keep ? 1 : 0)));
        return {
            ...hit,
            excerpt: Array.from(kept.keys())
                .filter((index) => kept[index])
                .map((index) => line[index])
                .join(""),
            ranges: hit.ranges
                .map(([from, to]): [number, number] => [at[from], at[to]])
                .filter(([from, to]) => to > from),
        };
    }
}
