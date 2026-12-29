import type { EditorState, Line } from "@codemirror/state";
import type { ChosenLine } from "./ChosenLine";
import { ParsedState } from "./ParsedState";

type Mark = { name: string; from: number; to: number };

/** The lines of the selection. */
export class ChosenLines {
    private static readonly CALLOUT = /^\s*\[!\w+\][+-]?(?=\s|$)/;
    // The parser knows no box without words, and no bullet without words right under a text.
    private static readonly EMPTY_BOX = /^\[[ xX]\]\s*$/;
    private static readonly EMPTY_ITEM = /^[-*+]\s+(?:\[[ xX]\]\s*)?$/;

    static of(state: EditorState): ChosenLine[] {
        const { from, to } = state.selection.main;
        const { doc } = state;
        const first = doc.lineAt(from);
        let last = doc.lineAt(to).number;
        // A triple click ends at the start of the next line, which the person did not choose.
        if (last > first.number && to === doc.line(last).from) last -= 1;
        const marks = ChosenLines.#marks(state, first.from, doc.line(last).to);
        const found: ChosenLine[] = [];
        let next = 0;
        for (let number = first.number; number <= last; number += 1) {
            const line = doc.line(number);
            const own: Mark[] = [];
            for (; next < marks.length && marks[next].from <= line.to; next += 1) {
                own.push(marks[next]);
            }
            const text = line.from + ChosenLines.#words(line, own);
            const start = Math.max(from, text);
            found.push({ line, from: start, to: Math.max(start, Math.min(to, line.to)), text });
        }
        return found;
    }

    /** How many characters of a line come before its words. */
    static start(state: EditorState, line: Line): number {
        return ChosenLines.#words(line, ChosenLines.#marks(state, line.from, line.to));
    }

    // Only the parser knows if a number or a sign is a mark or a word of the person.
    static #marks(state: EditorState, start: number, end: number): Mark[] {
        const found: Mark[] = [];
        ParsedState.tree(state)?.iterate({
            from: start,
            to: end,
            enter: ({ name, from, to, node }) => {
                const mark =
                    /^(ListMark|TaskMarker|QuoteMark)$/.test(name) ||
                    (name === "HeaderMark" && node.parent?.name.startsWith("ATX"));
                if (mark && from >= start) found.push({ name, from, to });
            },
        });
        return found;
    }

    static #words(line: Line, marks: Mark[]): number {
        const skip = (at: number) => at + /^\s*/.exec(line.text.slice(at))![0].length;
        let at = skip(0);
        let last = "";
        for (const { name, from, to } of marks) {
            if (from - line.from !== at) break;
            at = to - line.from;
            if (name === "HeaderMark") return skip(at);
            if (name === "QuoteMark") {
                at += ChosenLines.CALLOUT.exec(line.text.slice(at))?.[0].length ?? 0;
            }
            at = skip(at);
            last = name;
        }
        const empty = last === "ListMark" ? ChosenLines.EMPTY_BOX : ChosenLines.EMPTY_ITEM;
        return empty.test(line.text.slice(at)) ? line.length : at;
    }
}
