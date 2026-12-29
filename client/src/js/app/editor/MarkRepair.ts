import { EditorState, StateEffect, StateField, type Transaction } from "@codemirror/state";
import type { FormatSpan } from "./FormatSpan";
import { InlineRewrite } from "./InlineRewrite";
import { LineBreakInput } from "./LineBreakInput";
import { ListMark } from "./ListMark";
import { MarkSpans } from "./MarkSpans";
import { ParsedState } from "./ParsedState";
import type { Rewrite } from "./Rewrite";

/**
 * Keeps Markdown right while the marks are hidden: an edit at a hidden mark goes to the side that
 * the person sees, and a change never leaves half of a pair.
 */
export class MarkRepair {
    // A space typed at the end of a run goes outside it; the next word pulls it back in.
    static readonly carry = StateEffect.define<{ at: number; close: number; mark: string }>();
    // Bold or italic asked for with no selection, for what is typed next.
    static readonly pending = StateEffect.define<string>();

    static readonly carried = StateField.define<{
        at: number;
        close: number;
        mark: string;
    } | null>({
        create: () => null,
        update: (value, transaction) => {
            const effect = transaction.effects.find((found) => found.is(MarkRepair.carry));
            if (effect) return effect.value as { at: number; close: number; mark: string };
            return transaction.docChanged || transaction.selection ? null : value;
        },
    });

    static readonly wanted = StateField.define<string>({
        create: () => "",
        update: (value, transaction) => {
            const effect = transaction.effects.find((found) => found.is(MarkRepair.pending));
            if (effect) return effect.value as string;
            return transaction.docChanged || transaction.selection ? "" : value;
        },
    });

    /** The change to make in place of one change, or `null` to leave it as it is. */
    static rewrite(
        transaction: Transaction,
        from: number,
        to: number,
        insert: string,
    ): Rewrite | null {
        const state = ParsedState.of(transaction.startState);
        if (!state) return null;
        const all = MarkSpans.around(state, from, to);

        const carried = state.field(MarkRepair.carried);
        if (carried && from === to && from === carried.at && insert && !/\s/.test(insert)) {
            const space = state.sliceDoc(carried.close, carried.at).slice(carried.mark.length);
            return {
                from: carried.close,
                to: carried.at,
                insert: space + insert + carried.mark,
                cursor: carried.close + space.length + insert.length,
            };
        }
        const wanted = state.field(MarkRepair.wanted);
        if (wanted && from === to && insert.trim()) {
            return {
                from,
                to,
                insert: wanted + insert + wanted,
                cursor: from + wanted.length + insert.length,
            };
        }
        // Enter takes the spaces beside the cursor away.
        if (from < to && insert.includes("\n") && !/\S|\n/.test(state.sliceDoc(from, to))) {
            return LineBreakInput.replace(state, all, from, to, insert);
        }
        return from === to
            ? MarkRepair.#insertion(state, all, from, insert)
            : MarkRepair.#removal(state, all, from, to, insert);
    }

    static #insertion(
        state: EditorState,
        all: FormatSpan[],
        place: number,
        insert: string,
    ): Rewrite | null {
        // Nothing can go into the middle of a mark.
        const mark = MarkSpans.marks(all.filter(({ name }) => name !== "Heading")).find(
            ([from, to]) => from < place && place < to,
        );
        const at = mark ? mark[1] : place;
        if (insert.includes("\n")) return LineBreakInput.rewrite(state, all, at, insert);
        const text = insert.trim();
        const heading = all.find(({ name, from, open }) => {
            return name === "Heading" && at >= from && at < open;
        });
        if (heading) return MarkRepair.#put(heading.open, insert);
        const list = text ? ListMark.at(state, at) : null;
        if (list?.first && at >= list.line && at < list.open) {
            const inner = all.find(({ name, from }) => name === "Heading" && from === list.open);
            return MarkRepair.#put(inner?.open ?? list.open, insert);
        }
        const runs = all.filter(({ name }) => name !== "Heading").reverse();
        const plain = !/[*_`~[\]\\]/.test(insert);

        // Between two marks the text goes between them, where both stay marks.
        const ending = runs.find((run) => at === run.to);
        const outer = runs.find((run) => at === run.close);
        const loose = (run: FormatSpan, to: number) =>
            plain && text !== "" && !InlineRewrite.closes(state, run.close, to, insert[0]);
        const last = outer && !(ending && loose(ending, at)) ? outer : ending;
        if (last) {
            // Runs that end at the same place have their marks side by side.
            let to = last.to;
            for (const run of runs) if (run.close === to) to = run.to;
            const words = insert.trimEnd();
            const space = insert.slice(words.length);
            if (at === last.close && (!space || !plain)) {
                return mark ? MarkRepair.#put(at, insert) : null;
            }
            if (at === last.close || loose(last, to)) {
                return MarkRepair.#ending(state, last.close, last.close, to, words, space);
            }
        }

        const beginning = runs.find((run) => at === run.from);
        const around = runs.find((run) => at === run.open);
        const free = (run: FormatSpan, from: number) =>
            plain &&
            text !== "" &&
            !InlineRewrite.opens(state, from, run.open, insert[insert.length - 1]);
        const first = around && !(beginning && free(beginning, at)) ? around : beginning;
        if (first && plain) {
            let from = first.from;
            for (const run of runs) if (run.open === from) from = run.from;
            const words = insert.trimStart();
            const space = insert.slice(0, insert.length - words.length);
            if (at === first.open ? space !== "" : free(first, from)) {
                const start = space + state.sliceDoc(from, first.open) + words;
                const cursor = from + (words ? start.length : space.length);
                return { from, to: first.open, insert: start, cursor };
            }
        }
        return mark ? MarkRepair.#put(at, insert) : null;
    }

    // Words in place of [from, close] at the end of a run, with their last spaces behind its mark.
    static #ending(
        state: EditorState,
        from: number,
        close: number,
        to: number,
        words: string,
        space: string,
    ): Rewrite {
        const mark = state.sliceDoc(close, to);
        const end = from + words.length;
        const cursor = space ? end + mark.length + space.length : end;
        const carry = space ? { at: cursor, close: end, mark } : undefined;
        return { from, to, insert: words + mark + space, cursor, carry };
    }

    static #put(at: number, insert: string): Rewrite {
        return { from: at, to: at, insert, cursor: at + insert.length };
    }

    static #removal(
        state: EditorState,
        all: FormatSpan[],
        start: number,
        end: number,
        insert: string,
    ): Rewrite | null {
        let from = start;
        let to = end;
        let before = "";
        let after = "";
        // Inner runs first.
        for (const span of [...all].reverse()) {
            if (span.name === "Heading") {
                // A heading that joins a line with text loses its mark.
                if (to === span.from && !insert && state.doc.lineAt(from).from < from) {
                    to = span.open;
                } else if (
                    from <= span.from &&
                    to > span.from &&
                    from < state.doc.lineAt(span.from).from + 1 &&
                    span.from > 0
                ) {
                    to = Math.max(to, span.open);
                }
                continue;
            }
            const whole = from <= span.open && to >= span.close;
            if (whole && !insert) {
                from = Math.min(from, span.from);
                to = Math.max(to, span.to);
                continue;
            }
            if (whole) {
                from = Math.max(from, span.open);
                to = Math.min(to, span.close);
                continue;
            }
            const cutsOpen = from < span.open && to > span.from;
            const cutsClose = from < span.to && to > span.close;
            if (cutsOpen) {
                if (from < span.from) after = state.sliceDoc(span.from, span.open) + after;
                else from = span.open;
                if (to < span.open) to = span.open;
            }
            if (cutsClose) {
                if (to > span.to) before += state.sliceDoc(span.close, span.to);
                else to = span.close;
                if (from > span.close) from = span.close;
            }
            if (insert) continue;
            // No space may be left against the inside of a mark.
            if (to === span.close && from > span.open) {
                const space = /\s*$/.exec(state.sliceDoc(span.open, from))![0];
                if (space) {
                    const mark = state.sliceDoc(span.close, span.to);
                    return {
                        from: from - space.length,
                        to: span.to,
                        insert: mark + space,
                        cursor: from - space.length + mark.length + space.length,
                    };
                }
            }
            if (from === span.open && to < span.close) {
                const space = /^\s*/.exec(state.sliceDoc(to, span.close))![0];
                if (space) {
                    return {
                        from: span.from,
                        to: to + space.length,
                        insert: space + state.sliceDoc(span.from, span.open),
                        cursor: span.from,
                    };
                }
            }
        }
        // A corrected word can bring a space, which has no place against the mark.
        const words = insert.trimEnd();
        if (words && words !== insert && !insert.includes("\n")) {
            const runs = [...all].reverse().filter(({ name }) => name !== "Heading");
            const last = runs.find((run) => run.open <= from && run.close === to);
            if (last) {
                let high = last.to;
                for (const run of runs) if (run.close === high) high = run.to;
                const space = insert.slice(words.length);
                return MarkRepair.#ending(state, from, to, high, before + words, space);
            }
        }
        if (from === start && to === end && !before && !after) return null;
        const full = before + insert + after;
        return { from, to, insert: full, cursor: from + before.length + insert.length };
    }
}
