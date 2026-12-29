import type { EditorState, Line } from "@codemirror/state";
import { ChosenLines } from "./ChosenLines";
import { EmbedLine } from "./EmbedLine";
import type { FormatSpan } from "./FormatSpan";
import type { InlineKind } from "./InlineKind";
import { MarkSpans } from "./MarkSpans";
import { ParsedState } from "./ParsedState";
import { TableBlock } from "./TableBlock";

type Part = [from: number, to: number];

/** Works out the text that a format gives. The marks of two formats never cross. */
export class InlineRewrite {
    static readonly MARKS: Record<InlineKind, string> = {
        bold: "**",
        italic: "*",
        strike: "~~",
        code: "`",
    };
    private static readonly NAMES: Record<InlineKind, FormatSpan["name"]> = {
        bold: "StrongEmphasis",
        italic: "Emphasis",
        strike: "Strikethrough",
        code: "InlineCode",
    };
    // Lines where a mark is only text, or would break the line.
    private static readonly CLOSED =
        /^(FencedCode|CodeBlock|HTMLBlock|HorizontalRule|LinkReference)$/;
    // A mark goes around these and never into them.
    private static readonly WHOLE = /^(InlineCode|Image|Autolink|HTMLTag|Entity|Escape|URL)$/;
    // What the Markdown parser reads as a sign beside a mark.
    private static readonly SIGN = /[\p{S}\p{P}]/u;

    constructor(
        private readonly state: EditorState,
        private readonly kind: InlineKind,
    ) {}

    /** True when the marks in [from, to] still end their run with this letter behind them. */
    static closes(state: EditorState, from: number, to: number, next: string): boolean {
        return InlineRewrite.#edge(state.sliceDoc(from, to), state.sliceDoc(from - 1, from), next);
    }

    /** True when the marks in [from, to] still start their run with this letter before them. */
    static opens(state: EditorState, from: number, to: number, before: string): boolean {
        return InlineRewrite.#edge(state.sliceDoc(from, to), state.sliceDoc(to, to + 1), before);
    }

    static #edge(marks: string, inside: string, outside: string): boolean {
        if (/^`+$/.test(marks) || /\s/.test(outside)) return true;
        if (InlineRewrite.SIGN.test(outside)) return true;
        return !marks.includes("_") && !InlineRewrite.SIGN.test(inside);
    }

    /** The runs of this format on the lines of [from, to]. */
    runs(from: number, to: number): FormatSpan[] {
        const name = InlineRewrite.NAMES[this.kind];
        return MarkSpans.around(this.state, from, to).filter((span) => span.name === name);
    }

    /** True when a mark can be written at this place. */
    takes(at: number): boolean {
        const line = this.state.doc.lineAt(at);
        let closed = false;
        ParsedState.tree(this.state)?.iterate({
            from: at,
            to: at,
            enter: ({ name }) => {
                if (InlineRewrite.CLOSED.test(name)) closed = true;
            },
        });
        if (closed) return false;
        return !line.text.trim() || this.#open(line).some(([from, to]) => from <= at && at <= to);
    }

    /** The pieces of a range that can have the format, without the spaces at their ends. */
    parts(from: number, to: number): Part[] {
        const { doc } = this.state;
        const found: Part[] = [];
        for (let number = doc.lineAt(from).number; number <= doc.lineAt(to).number; number += 1) {
            for (const [start, end] of this.#open(doc.line(number))) {
                const part = this.#trim([Math.max(from, start), Math.min(to, end)], new Set());
                if (part[0] < part[1]) found.push(this.#grow(part));
            }
        }
        return found;
    }

    /** True when each visible character of the parts has the format. */
    covers(parts: Part[]): boolean {
        return this.covered(parts) === true;
    }

    /** The same, or `null` when the parts have no visible character. */
    covered(parts: Part[]): boolean | null {
        if (parts.length === 0) return null;
        const from = parts[0][0];
        const to = parts[parts.length - 1][1];
        const spans = MarkSpans.around(this.state, from, to);
        const marks = InlineRewrite.#places(MarkSpans.marks(spans));
        const inside = InlineRewrite.#places(
            spans
                .filter((span) => span.name === InlineRewrite.NAMES[this.kind])
                .map((span) => [Math.max(from, span.open), Math.min(to, span.close)]),
        );
        const text = this.state.sliceDoc(from, to);
        let seen = false;
        for (const [start, end] of parts) {
            for (let at = start; at < end; at += 1) {
                if (marks.has(at) || /\s/.test(text[at - from])) continue;
                if (!inside.has(at)) return false;
                seen = true;
            }
        }
        return seen || null;
    }

    /** The change that gives the format to the parts, or takes it away. */
    make(parts: Part[], on: boolean) {
        const first = parts[0][0];
        const last = parts[parts.length - 1][1];
        const runs = this.runs(first, last).filter((run) =>
            parts.some(([from, to]) =>
                on ? run.from <= to && run.to >= from : run.open < to && run.close > from,
            ),
        );
        const gone = new Set<number>();
        const covered = runs.map((run): Part => {
            const [open, close] = this.#content(run);
            for (let at = run.from; at < open; at += 1) gone.add(at);
            for (let at = close; at < run.to; at += 1) gone.add(at);
            return [open, close];
        });
        const low = Math.min(first, ...runs.map((run) => run.from));
        const high = Math.max(last, ...runs.map((run) => run.to));
        const others = MarkSpans.around(this.state, low, high).filter(
            (span) => span.name !== InlineRewrite.NAMES[this.kind] && span.name !== "Heading",
        );
        const wanted = on
            ? InlineRewrite.#join([...covered, ...parts], gone)
            : parts.reduce(InlineRewrite.#without, covered);
        const pieces = wanted
            .flatMap((piece) => this.#clip(piece))
            .flatMap((piece) => this.#nest(this.#trim(piece, gone), others))
            .map((piece) => this.#flank(this.#trim(piece, gone), gone))
            .filter(([from, to]) => from < to);
        return this.#write(pieces, gone, InlineRewrite.#places(MarkSpans.marks(others)), [
            Math.min(low, ...pieces.map(([from]) => from)),
            Math.max(high, ...pieces.map(([, to]) => to)),
        ]);
    }

    // The new text, and where the visible characters of the old one are in it.
    #write(pieces: Part[], gone: Set<number>, marks: Set<number>, [from, to]: Part) {
        const places = new Map<number, number>();
        const starts = new Map(pieces.map((piece) => [piece[0], piece]));
        const text = this.state.sliceDoc(from, to);
        let insert = "";
        let close = "";
        let end = -1;
        for (let at = from; at <= to; at += 1) {
            if (close && at === end) {
                insert += close;
                close = "";
            }
            const piece = starts.get(at);
            if (piece) {
                const [before, after] = this.#pair(piece, gone);
                insert += before;
                close = after;
                end = piece[1];
            }
            if (at === to || gone.has(at)) continue;
            if (!marks.has(at)) places.set(at, from + insert.length);
            insert += text[at - from];
        }
        return { from, to, insert, places, pieces };
    }

    #pair([from, to]: Part, gone: Set<number>): [string, string] {
        const mark = InlineRewrite.MARKS[this.kind];
        if (this.kind !== "code") return [mark, mark];
        const text = [...Array(to - from).keys()]
            .filter((offset) => !gone.has(from + offset))
            .map((offset) => this.state.sliceDoc(from + offset, from + offset + 1))
            .join("");
        const inside = text.match(/`+/g);
        if (!inside) return [mark, mark];
        let width = 1;
        while (inside.some((found) => found.length === width)) width += 1;
        return [`${mark.repeat(width)} `, ` ${mark.repeat(width)}`];
    }

    // Code with a backtick in it has a space at each end that is no part of the code.
    #content({ name, open, close }: FormatSpan): Part {
        const text = this.state.sliceDoc(open, close);
        const spaced = name === "InlineCode" && /^ .*`.* $/s.test(text);
        return spaced ? [open + 1, close - 1] : [open, close];
    }

    // The places on a line where words are: all of it after its marks, or the cells of a table.
    #open(line: Line): Part[] {
        const cells: Part[] = [];
        let closed = false;
        let table = false;
        let end = line.to;
        // The line of column widths is hidden, and no format writes into it.
        if (TableBlock.WIDTHS.test(line.text)) return [];
        ParsedState.tree(this.state)?.iterate({
            from: line.from,
            to: line.to,
            enter: ({ name, from, to, node }) => {
                if (InlineRewrite.CLOSED.test(name)) closed = true;
                else if (name === "Table") {
                    table = true;
                    closed ||= this.#kept(from);
                } else if (name === "TableCell" && from >= line.from) cells.push([from, to]);
                else if (name === "HeaderMark") {
                    if (node.parent?.name.startsWith("Setext")) closed ||= from >= line.from;
                    else if (from > line.from && node.prevSibling) end = from;
                }
            },
        });
        if (closed || EmbedLine.parse(line.text.trim())) return [];
        return table ? cells : [[line.from + ChosenLines.start(this.state, line), end]];
    }

    // True for the table at `from` when the chosen text reaches its line of widths: the two stay
    // as they are then. A table that shows as text can be chosen without that line.
    #kept(from: number): boolean {
        const { doc, selection } = this.state;
        const head = doc.lineAt(from);
        if (head.number === 1) return false;
        const above = doc.line(head.number - 1);
        const { main } = selection;
        return TableBlock.WIDTHS.test(above.text) && main.from <= above.to && main.to >= above.from;
    }

    #grow(part: Part): Part {
        const line = this.state.doc.lineAt(part[0]);
        const whole: Part[] = [...line.text.matchAll(/!?\[\[[^[\]\n]+\]\]/g)].map((match) => [
            line.from + match.index,
            line.from + match.index + match[0].length,
        ]);
        const texts: [Part, Part][] = [];
        ParsedState.tree(this.state)?.iterate({
            from: line.from,
            to: line.to,
            enter: ({ name, from, to, node }) => {
                if (
                    InlineRewrite.WHOLE.test(name) &&
                    !(this.kind === "code" && name === "InlineCode")
                ) {
                    whole.push([from, to]);
                } else if (name === "Link" && node.getChild("URL")) {
                    const [open, close] = node.getChildren("LinkMark");
                    texts.push([
                        [from, to],
                        [open.to, close.from],
                    ]);
                }
            },
        });
        let [from, to] = part;
        // A link can hold code, so growing once can reach one more.
        for (let round = 0; round < 3; round += 1) {
            for (const [start, end] of whole) {
                if (from >= end || to <= start) continue;
                from = Math.min(from, start);
                to = Math.max(to, end);
            }
            for (const [[start, end], [open, close]] of texts) {
                if (from >= end || to <= start || (from >= open && to <= close)) continue;
                from = Math.min(from, start);
                to = Math.max(to, end);
            }
        }
        return [from, to];
    }

    #clip([from, to]: Part): Part[] {
        const { doc } = this.state;
        const found: Part[] = [];
        for (let number = doc.lineAt(from).number; number <= doc.lineAt(to).number; number += 1) {
            for (const [start, end] of this.#open(doc.line(number))) {
                if (start < to && end > from)
                    found.push([Math.max(from, start), Math.min(to, end)]);
            }
        }
        return found;
    }

    // Cuts a piece where the marks of another format would cross its own.
    #nest([start, end]: Part, others: FormatSpan[]): Part[] {
        let from = start;
        let to = end;
        for (const other of others) {
            if (from > other.from && from < other.open) from = other.open;
            if (from >= other.close && from < other.to) from = other.to;
            if (to > other.close && to < other.to) to = other.close;
            if (to > other.from && to <= other.open) to = other.from;
            if (from >= to) return [];
            if (from >= other.to || to <= other.from) continue;
            if (from >= other.open && to <= other.close) continue;
            if (this.kind !== "code" && from <= other.open && to >= other.close) {
                from = Math.min(from, other.from);
                to = Math.max(to, other.to);
                continue;
            }
            const cut: Part[] = [
                [from, other.from],
                [Math.max(from, other.open), Math.min(to, other.close)],
                [other.to, to],
            ];
            return cut
                .filter(([low, high]) => low < high)
                .flatMap((piece) => this.#nest(this.#trim(piece, new Set()), others));
        }
        return [[from, to]];
    }

    // A mark between a letter and a sign is only text, so the sign stays outside.
    #flank([start, end]: Part, gone: Set<number>): Part {
        if (this.kind === "code") return [start, end];
        let from = start;
        let to = end;
        const word = (at: number) => {
            const sign = this.state.sliceDoc(at, at + 1);
            return at >= 0 && sign !== "" && !/\s/.test(sign) && !InlineRewrite.SIGN.test(sign);
        };
        const sign = (at: number) => InlineRewrite.SIGN.test(this.state.sliceDoc(at, at + 1));
        let before = from - 1;
        while (gone.has(before)) before -= 1;
        let after = to;
        while (gone.has(after)) after += 1;
        const [low, high] = this.#grow([from, Math.min(from + 1, to)]);
        if (word(before) && sign(from) && low === from && high === from + 1) from += 1;
        const [left, right] = this.#grow([Math.max(from, to - 1), to]);
        if (word(after) && sign(to - 1) && left === to - 1 && right === to) to -= 1;
        return [from, to];
    }

    #space(at: number): boolean {
        return /\s/.test(this.state.sliceDoc(at, at + 1));
    }

    #trim([start, end]: Part, gone: Set<number>): Part {
        let from = start;
        let to = end;
        while (from < to && (gone.has(from) || this.#space(from))) from += 1;
        while (from < to && (gone.has(to - 1) || this.#space(to - 1))) to -= 1;
        return [from, to];
    }

    static #join(parts: Part[], gone: Set<number>): Part[] {
        const joined: Part[] = [];
        for (const [from, to] of [...parts].sort((a, b) => a[0] - b[0])) {
            const last = joined[joined.length - 1];
            let reach = last ? last[1] : 0;
            while (last && reach < from && gone.has(reach)) reach += 1;
            if (last && reach >= from) last[1] = Math.max(last[1], to);
            else joined.push([from, to]);
        }
        return joined;
    }

    static #without(this: void, parts: Part[], [from, to]: Part): Part[] {
        return parts.flatMap(([start, end]) =>
            (
                [
                    [start, Math.min(end, from)],
                    [Math.max(start, to), end],
                ] as Part[]
            ).filter(([low, high]) => low < high),
        );
    }

    static #places(ranges: [number, number][]): Set<number> {
        const places = new Set<number>();
        for (const [from, to] of ranges) for (let at = from; at < to; at += 1) places.add(at);
        return places;
    }
}
