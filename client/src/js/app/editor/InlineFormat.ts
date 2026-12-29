import type { EditorState, SelectionRange, TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { ChosenLines } from "./ChosenLines";
import { CodeFence } from "./CodeFence";
import type { InlineKind } from "./InlineKind";
import { InlineRewrite } from "./InlineRewrite";
import { MarkRepair } from "./MarkRepair";
import { MarkSpans } from "./MarkSpans";
import { ParsedState } from "./ParsedState";

/** Bold, italic, strikethrough and code for the selection, or for the word at the cursor. */
export class InlineFormat {
    /** True when the whole selection has the format. */
    static active(state: EditorState, kind: InlineKind): boolean {
        if (!ParsedState.tree(state)) return false;
        const { main } = state.selection;
        const rewrite = new InlineRewrite(state, kind);
        if (main.empty) {
            if (state.field(MarkRepair.wanted, false) === InlineRewrite.MARKS[kind]) return true;
            return rewrite
                .runs(main.head, main.head)
                .some((run) => run.open <= main.head && main.head <= run.close);
        }
        if (kind === "code" && CodeFence.active(state)) return true;
        // One line without the format is enough to know, and a selection can be very long.
        let seen = false;
        for (const { from, to } of ChosenLines.of(state)) {
            const covered = rewrite.covered(rewrite.parts(from, to));
            if (covered === false) return false;
            if (covered) seen = true;
        }
        return seen;
    }

    /** False where the marks would be text, such as in a block of code. */
    static can(state: EditorState, kind: InlineKind): boolean {
        if (state.readOnly || !ParsedState.tree(state)) return false;
        if (kind === "code" && CodeFence.wants(state)) return CodeFence.can(state);
        const rewrite = new InlineRewrite(state, kind);
        const { main } = state.selection;
        if (main.empty) return rewrite.takes(main.head);
        return ChosenLines.of(state).some(({ from, to }) => rewrite.parts(from, to).length > 0);
    }

    static toggle(view: EditorView, kind: InlineKind): boolean {
        // Without the whole tree the marks further down would be read as text.
        const state = ParsedState.of(view.state);
        if (!state) return false;
        const { main } = state.selection;
        if (!InlineFormat.can(state, kind)) return false;
        if (kind === "code" && CodeFence.wants(state)) {
            view.dispatch(CodeFence.toggle(state));
            return true;
        }
        const rewrite = new InlineRewrite(state, kind);
        if (main.empty) return InlineFormat.#cursor(view, state, kind, rewrite);
        const parts = InlineFormat.#parts(state, rewrite);
        return InlineFormat.#apply(view, state, kind, parts, !rewrite.covers(parts));
    }

    static #parts(state: EditorState, rewrite: InlineRewrite): [number, number][] {
        return ChosenLines.of(state).flatMap(({ from, to }) => rewrite.parts(from, to));
    }

    // With no selection: the run or the word at the cursor, or what is typed next.
    static #cursor(
        view: EditorView,
        state: EditorState,
        kind: InlineKind,
        rewrite: InlineRewrite,
    ): boolean {
        const at = state.selection.main.head;
        const mark = InlineRewrite.MARKS[kind];
        const run = rewrite.runs(at, at).find((found) => found.from <= at && at <= found.to);
        if (run) {
            // At the end of a run, the next letter goes outside it.
            if (at === run.close) {
                view.dispatch({ selection: { anchor: run.to }, userEvent: "format" });
                return true;
            }
            // Just behind it, the next letter goes back in. A second pair there would be only text.
            if (at === run.to) {
                view.dispatch({ selection: { anchor: run.close }, userEvent: "format" });
                return true;
            }
            return InlineFormat.#apply(view, state, kind, [[run.open, run.close]], false);
        }
        const word = state.wordAt(at);
        if (word && at > word.from && at < word.to) {
            return InlineFormat.#apply(view, state, kind, rewrite.parts(word.from, word.to), true);
        }
        if (state.field(MarkRepair.wanted, false) !== undefined) {
            view.dispatch({ effects: MarkRepair.pending.of(mark) });
            return true;
        }
        // With the marks in sight, the pair is there at once, and a second press removes it.
        const width = mark.length;
        const around = state.sliceDoc(Math.max(0, at - width - 1), at + width + 1);
        const empty = around.endsWith(mark + mark + state.sliceDoc(at + width, at + width + 1));
        const more = [at - width - 1, at + width].some(
            (place) => place >= 0 && state.sliceDoc(place, place + 1) === mark[0],
        );
        view.dispatch(
            empty && !more
                ? {
                      changes: { from: at - width, to: at + width },
                      userEvent: "format",
                  }
                : {
                      changes: { from: at, insert: mark + mark },
                      selection: { anchor: at + width },
                      userEvent: "format",
                  },
        );
        return true;
    }

    static #apply(
        view: EditorView,
        state: EditorState,
        kind: InlineKind,
        parts: [number, number][],
        on: boolean,
    ): boolean {
        if (parts.length === 0) return false;
        const { main } = state.selection;
        const change = new InlineRewrite(state, kind).make(parts, on);
        const { from, to, insert, places, pieces } = change;
        const words = on ? InlineFormat.#within(parts, pieces) : parts;
        const spec: TransactionSpec = {
            changes: { from, to, insert },
            selection: InlineFormat.#selection(main, words, places),
            userEvent: "format",
            scrollIntoView: true,
        };
        // Markdown cannot write some formats, such as two on a part of a word. Then nothing changes.
        const end = from + insert.length;
        const after = ParsedState.of(state.update(spec).state);
        if (!after) return false;
        if (InlineFormat.#visible(state, from, to) !== InlineFormat.#visible(after, from, end)) {
            return false;
        }
        if (!main.empty && InlineFormat.active(after, kind) !== on) return false;
        view.dispatch(spec);
        return true;
    }

    // A sign that must stay outside the marks is not selected after it.
    static #within(parts: [number, number][], pieces: [number, number][]): [number, number][] {
        const low = pieces.reduce((least, [from]) => Math.min(least, from), Infinity);
        const high = pieces.reduce((most, [, to]) => Math.max(most, to), 0);
        return parts.map(([from, to]) => [Math.max(from, low), Math.min(to, high)]);
    }

    // The same words, inside all marks.
    static #selection(
        main: SelectionRange,
        parts: [number, number][],
        places: Map<number, number>,
    ): { anchor: number; head: number } {
        const kept = [...places.keys()];
        const place = (at: number) => places.get(at) ?? 0;
        if (main.empty) {
            const next = kept.find((at) => at >= main.head);
            const last = kept.filter((at) => at < main.head).pop();
            const head = last !== undefined ? place(last) + 1 : place(next ?? kept[0]);
            return { anchor: head, head };
        }
        // Only the ends count, and a note can have very many parts.
        const inside = (at: number) => parts.some(([from, to]) => from <= at && at < to);
        const first = kept.find(inside);
        const last = kept.reverse().find(inside);
        if (first === undefined || last === undefined) {
            return { anchor: main.anchor, head: main.head };
        }
        const start = place(first);
        const end = place(last) + 1;
        return main.anchor <= main.head
            ? { anchor: start, head: end }
            : { anchor: end, head: start };
    }

    // What the person reads on the lines of a range, without spaces.
    static #visible(state: EditorState, from: number, to: number): string {
        const start = state.doc.lineAt(from).from;
        const end = state.doc.lineAt(to).to;
        const marks = MarkSpans.marks(MarkSpans.around(state, start, end)).sort(
            (a, b) => a[0] - b[0],
        );
        let text = "";
        let at = start;
        for (const [open, close] of marks) {
            if (open > at) text += state.sliceDoc(at, open);
            at = Math.max(at, close);
        }
        return (text + state.sliceDoc(Math.min(at, end), end)).replace(/\s/g, "");
    }
}
