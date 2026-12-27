import { syntaxTree } from "@codemirror/language";
import { ChangeSet, type EditorState, type Line } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { ChosenLines } from "./ChosenLines";
import type { LineKind } from "./LineKind";
import { ParsedState } from "./ParsedState";

/** Changes the kind of the chosen lines: a heading, a list, a box, a quote or normal text. */
export class LineStyle {
    private static readonly MARKS: Record<LineKind, string> = {
        text: "",
        h1: "# ",
        h2: "## ",
        h3: "### ",
        list: "- ",
        check: "- [ ] ",
        quote: "> ",
    };
    private static readonly CLOSED = /^(FencedCode|CodeBlock|HTMLBlock|HorizontalRule|Table)$/;
    private static readonly BLANK = /^[\s>]*$/;
    // The quotes and indent of a list line, its sign and its box.
    private static readonly LIST = /^([\s>]*)([-*+]|\d{1,9}[.)])(?:\s+|$)(\[[ xX]\](?:\s+|$))?/;
    // A number behind the sign of an item is a word for the person, as in "- 1. Sow".
    private static readonly INNER =
        /^[\s>]*(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?(?=\d{1,9}[.)](?:\s|$))/;
    private static readonly NUMBER = /^\d{1,9}[.)](?:\s+|$)/;
    // Under a line of text these signs make it a heading.
    private static readonly UNDERLINE = /^ {0,3}(?:-+|=+)\s*$/;

    /** The kind of the chosen lines. A heading of level 4 to 6 is "heading". */
    static of(state: EditorState): LineKind | "heading" | "mixed" {
        const lines = LineStyle.#lines(state);
        const kinds = new Set(lines.map((line) => LineStyle.#kind(state, line)));
        return kinds.size === 1 ? [...kinds][0] : "mixed";
    }

    /** False in code, in a table and on a divider, where the mark would break the block. */
    static can(state: EditorState): boolean {
        if (state.readOnly) return false;
        return ChosenLines.of(state).every(({ line }) => {
            let open = true;
            syntaxTree(state).iterate({
                from: line.from,
                to: line.to,
                enter: ({ name }) => {
                    if (LineStyle.CLOSED.test(name)) open = false;
                },
            });
            return open;
        });
    }

    static set(view: EditorView, kind: LineKind): boolean {
        const { doc } = view.state;
        // The line below counts too.
        const below = Math.min(doc.length, doc.lineAt(view.state.selection.main.to).to + 1);
        const state = ParsedState.upTo(view.state, below);
        if (!state || !LineStyle.can(state)) return false;
        const { selection } = state;
        const lines = LineStyle.#lines(state);
        const first = lines[0].number;
        const last = lines[lines.length - 1].number;
        const starts = new Map(lines.map((line) => [line.number, LineStyle.#start(state, line)]));
        const specs: { from: number; to: number; insert: string }[] = [];
        for (let number = first; number <= last; number += 1) {
            const line = doc.line(number);
            const start = starts.get(number);
            const gap = start === undefined;
            const width = start ?? line.length;
            const old = line.text.slice(0, width);
            // An empty line inside a quote has the mark too, so that it stays one quote.
            const mark = gap ? (kind === "quote" ? ">" : "") : LineStyle.#mark(state, line, kind);
            if (mark === old) continue;
            // Markdown reads a line right under a quote or an item as a part of it.
            const above = kind === "text" && number === first && first > 1;
            const joins = above && doc.line(first - 1).text.trim();
            const over = joins ? LineStyle.#kind(state, doc.line(first - 1)) : "text";
            const insert = /^(quote|list|check)$/.test(over) ? `\n${mark}` : mark;
            specs.push({ from: line.from, to: line.from + width, insert });
        }
        if (specs.length === 0) return true;
        const marked = state.changes(specs);
        const { anchor, head, empty } = selection.main;
        // The words stay selected. A cursor goes behind the new mark.
        const place = (at: number) => {
            const line = doc.lineAt(at);
            const start = line.from + (starts.get(line.number) ?? at - line.from);
            const end = !empty && at === Math.max(anchor, head) && at > start;
            return marked.mapPos(Math.max(at, start), end ? -1 : 1);
        };
        const apart = last < doc.lines && LineStyle.#meets(state, doc.line(last), kind);
        const from = marked.mapPos(doc.line(last).to, 1);
        const changes = apart
            ? marked.compose(ChangeSet.of({ from, insert: "\n" }, marked.newLength))
            : marked;
        const after = ParsedState.upTo(state.update({ changes }).state, from);
        if (!after) return false;
        // A word that would become a mark would be gone for the person. Then nothing changes.
        for (const line of lines) {
            const words = marked.mapPos(line.from + starts.get(line.number)!, 1);
            const now = after.doc.lineAt(words);
            const number = LineStyle.NUMBER.exec(now.text.slice(words - now.from))?.[0] ?? "";
            const start = now.from + LineStyle.#start(after, now);
            if (start > words && start !== words + number.length) return false;
        }
        view.dispatch({
            changes,
            selection: { anchor: place(anchor), head: place(head) },
            userEvent: "format",
            scrollIntoView: true,
        });
        return true;
    }

    // The chosen lines with words, or the first line when none has any.
    static #lines(state: EditorState) {
        const lines = ChosenLines.of(state).map(({ line }) => line);
        const full = lines.filter((line) => !LineStyle.BLANK.test(line.text));
        return full.length > 0 ? full : lines.slice(0, 1);
    }

    // How many characters of a line come before its words.
    static #start(state: EditorState, line: Line): number {
        const start = ChosenLines.start(state, line);
        return LineStyle.INNER.exec(line.text.slice(0, start))?.[0].length ?? start;
    }

    // True when the line below would change what a line of the new kind is, or be changed by it.
    static #meets(state: EditorState, line: Line, kind: LineKind): boolean {
        const next = state.doc.line(line.number + 1);
        if (!next.text.trim()) return false;
        const below = LineStyle.#kind(state, next);
        if (kind === "quote") return below === "text";
        if (kind !== "text" || LineStyle.#start(state, line) === 0) return false;
        const numbered = below === "list" && /^[\s>]*\d/.test(next.text);
        return numbered || LineStyle.UNDERLINE.test(next.text);
    }

    static #kind(state: EditorState, line: Line): LineKind | "heading" {
        const marks = line.text.slice(0, LineStyle.#start(state, line));
        const heading = /(#{1,6})\s*$/.exec(marks);
        if (heading) {
            const kind = `h${heading[1].length}`;
            return kind === "h1" || kind === "h2" || kind === "h3" ? kind : "heading";
        }
        const list = LineStyle.LIST.exec(marks);
        if (list) return list[3] ? "check" : "list";
        return marks.includes(">") ? "quote" : "text";
    }

    static #mark(state: EditorState, line: Line, kind: LineKind): string {
        const marks = line.text.slice(0, LineStyle.#start(state, line));
        const old = LineStyle.#kind(state, line);
        const list = LineStyle.LIST.exec(marks);
        const numbered = list !== null && /\d/.test(list[2]);
        if (old === kind && !(kind === "list" && numbered)) return marks;
        // The number of a chapter, as in "1. Beds", stays in its heading.
        if (/^h\d$/.test(kind) && numbered) return `${LineStyle.MARKS[kind]}${list[2]} `;
        if (kind !== "list" && kind !== "check") return LineStyle.MARKS[kind];
        // A list line in a list or in a quote stays where it is.
        const lead = list ? list[1] : old === "text" ? marks : "";
        return lead + LineStyle.MARKS[kind];
    }
}
