import type { EditorState } from "@codemirror/state";
import type { FormatSpan } from "./FormatSpan";
import { InlineRewrite } from "./InlineRewrite";
import { ListMark } from "./ListMark";
import type { Rewrite } from "./Rewrite";

/**
 * An input with a line end, at hidden marks. Its first line goes to the text on the left and its
 * last line to the text on the right, so that both keep their marks.
 */
export class LineBreakInput {
    // The mark that a pasted line has itself.
    private static readonly OWN = /^\s*(?:(?:[-*+>]|\d{1,9}[.)]|#{1,6})\s+)+/;

    private readonly lead: string;
    private readonly body: string;
    private readonly tail: string;
    // The runs that end here, that start here, and that go on at both sides.
    private readonly ended: FormatSpan[];
    private readonly starting: FormatSpan[];
    private readonly open: FormatSpan[];
    // The marks of the runs that end are in [low, end], and of those that start in [start, high].
    private low: number;
    private end: number;
    private start: number;
    private high: number;

    private constructor(
        private readonly state: EditorState,
        private readonly spans: FormatSpan[],
        // The same place, or the two sides of the spaces that the input takes away.
        private readonly left: number,
        private readonly right: number,
        insert: string,
    ) {
        const last = insert.lastIndexOf("\n") + 1;
        this.lead = insert.slice(0, insert.indexOf("\n"));
        this.body = insert.slice(this.lead.length, last);
        this.tail = insert.slice(last);
        const runs = spans.filter(
            ({ name, from, to }) => name !== "Heading" && from <= right && left <= to,
        );
        this.low = this.end = left;
        this.start = this.high = right;
        this.ended = [];
        this.starting = [];
        // From the inside out: a run with only marks beside this place ends or starts here too.
        for (const run of [...runs].reverse()) {
            if (run.close <= this.end) {
                this.ended.push(run);
                this.low = Math.min(this.low, run.close);
                this.end = Math.max(this.end, run.to);
            } else if (run.open >= this.start) {
                this.starting.push(run);
                this.start = Math.min(this.start, run.from);
                this.high = Math.max(this.high, run.open);
            }
        }
        this.open = runs.filter((run) => !this.ended.includes(run) && !this.starting.includes(run));
    }

    /** The change to make in its place, or `null` to leave it as it is. */
    static rewrite(
        state: EditorState,
        spans: FormatSpan[],
        at: number,
        insert: string,
    ): Rewrite | null {
        const input = new LineBreakInput(state, spans, at, at, insert);
        return input.#beforeLine() ?? input.#betweenRuns();
    }

    /** The same for an input that takes the spaces in [from, to] away, as Enter does. */
    static replace(
        state: EditorState,
        spans: FormatSpan[],
        from: number,
        to: number,
        insert: string,
    ): Rewrite | null {
        // The space of a hidden mark is a part of the mark and stays.
        const mark = spans.find(({ open }) => from < open && open <= to);
        const start = mark ? mark.open : from;
        const input = new LineBreakInput(state, spans, start, to, insert);
        const found = (mark ? input.#beforeLine() : null) ?? input.#betweenRuns();
        if (found) return found;
        return mark ? { from: start, to, insert, cursor: start + insert.length } : null;
    }

    // At the first word of a line, the mark of the line goes along with the words.
    #beforeLine(): Rewrite | null {
        if (this.ended.length > 0 || this.open.length > 0) return null;
        const range = this.#lineMark();
        if (!range) return null;
        const [from, to] = range;
        const own = LineBreakInput.OWN.exec(this.tail)?.[0] ?? "";
        const words = this.tail.slice(own.length);
        const mark = this.state.sliceDoc(from, to);
        const heading = mark.startsWith("#");
        const above = this.lead + this.body + (heading ? own.replace(/#+\s+$/, "") : "");
        const until = Math.max(to, this.high);
        if (!words.trim()) {
            const before = above + (heading ? "" : own) + words;
            const insert = before + mark + this.state.sliceDoc(this.start, this.high);
            return { from, to: until, insert, cursor: from + before.length };
        }
        const text = words.trimStart();
        const space = words.slice(0, words.length - text.length);
        // Another mark than the one of the line stays, behind it.
        const kept = heading || own.trim() === mark.trim() ? "" : own;
        const [opening, rest] = this.#right(text) ?? [text, this.#opening()];
        const head = above + mark + kept + space + opening;
        return { from, to: until, insert: head + rest, cursor: from + head.length };
    }

    // The hidden mark of the line, when this place is before its first word.
    #lineMark(): [number, number] | null {
        const { left: at, start, state } = this;
        const line = state.doc.lineAt(at);
        const heading = this.spans.find(
            ({ name, from }) => name === "Heading" && from >= line.from && from <= line.to,
        );
        const list = ListMark.at(state, at);
        if (list?.first) {
            const open = heading?.from === list.open ? heading.open : list.open;
            // Text on the first line stays in the item, and so does an item that Enter makes.
            const moves =
                this.lead === "" && this.tail.trim() !== "" && !LineBreakInput.OWN.test(this.tail);
            if (at < list.open || (start <= open && moves)) return [list.line, open];
        }
        const here = heading && at >= heading.from && start <= heading.open;
        return here ? [heading.from, heading.open] : null;
    }

    #betweenRuns(): Rewrite | null {
        const { state, low, end, start, high, lead, tail, ended, starting, open } = this;
        if (ended.length + starting.length + open.length === 0) return null;
        const inside = open.length > 0;
        const outerLeft = Math.min(start, this.left);
        const outerRight = Math.max(end, this.right);

        const leftText = lead.trimEnd();
        const joinedLeft = this.#left(leftText);
        const first = joinedLeft || (inside && LineBreakInput.#plain(leftText)) ? leftText : "";
        const left = joinedLeft ?? state.sliceDoc(low, end) + first;

        const own = LineBreakInput.OWN.exec(tail)?.[0] ?? "";
        const rightText = tail.slice(own.length).trimStart();
        const joinedRight = this.#right(rightText);
        const last = joinedRight || (inside && LineBreakInput.#plain(rightText)) ? rightText : "";
        const [opening, rest] = joinedRight ?? [last, this.#opening()];

        // No space and no line end may be left against the inside of a mark.
        const inner = open[open.length - 1];
        const before =
            inner && ended.length === 0 && !first
                ? /(?:[^\S\n]*\n[\s>]*|[^\S\n]*)$/.exec(state.sliceDoc(inner.open, outerLeft))![0]
                : "";
        const after =
            inner && starting.length === 0 && !last
                ? /^[^\S\n]*(?:\n[\s>]*)?/.exec(state.sliceDoc(outerRight, inner.close))![0]
                : "";
        const close = [...open].reverse().map((run) => state.sliceDoc(run.close, run.to));
        const again = open.map((run) => state.sliceDoc(run.from, run.open)).join("");

        const above =
            left +
            close.join("") +
            before +
            lead.slice(first.length) +
            this.body +
            tail.slice(0, tail.length - last.length);
        const from = (ended.length > 0 ? low : outerLeft) - before.length;
        const to = (starting.length > 0 ? high : outerRight) + after.length;
        // Before words, the next letter goes in their run. On an empty line there are none.
        const head = after.includes("\n") ? above : above + after + again + opening;
        const insert = above + after + again + opening + rest;
        return { from, to, insert, cursor: from + head.length };
    }

    #opening(): string {
        return this.state.sliceDoc(this.start, this.high);
    }

    // The marks of the runs that end here, with the text in them, or `null` when it stays outside.
    #left(text: string): string | null {
        const { state, left: at, low, end } = this;
        if (low === end || !LineBreakInput.#plain(text)) return null;
        const holds = at > low && InlineRewrite.closes(state, low, at, text[0]);
        if (holds && at === end) return null;
        const place = holds ? at : low;
        return state.sliceDoc(low, place) + text + state.sliceDoc(place, end);
    }

    // The marks of the runs that start here with the text in them, cut behind the text.
    #right(text: string): [string, string] | null {
        const { state, right: at, start, high } = this;
        if (start === high || !LineBreakInput.#plain(text)) return null;
        const holds = at < high && InlineRewrite.opens(state, at, high, text[text.length - 1]);
        if (holds && at === start) return null;
        const place = holds ? at : high;
        return [state.sliceDoc(start, place) + text, state.sliceDoc(place, high)];
    }

    // Text with marks of its own stays outside the runs.
    static #plain(text: string): boolean {
        return text !== "" && !/[*_`~[\]\\]/.test(text);
    }
}
