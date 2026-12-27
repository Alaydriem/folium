import { syntaxTree } from "@codemirror/language";
import { ChangeSet, type EditorState, type Transaction } from "@codemirror/state";
import { MarkSpans } from "./MarkSpans";
import { ParsedState } from "./ParsedState";

/**
 * After an edit, a hidden mark that no longer formats anything would show as a stray character
 * that the person never typed. This finds those characters, so they can be removed.
 */
export class OrphanSweep {
    // All that a hidden mark is made of. Nothing else is ever removed.
    private static readonly SIGN = /[*_`~# ]/;
    private static readonly CODE = /^(FencedCode|CodeBlock)$/;

    /**
     * The change that removes them, made after the transaction, or `null`. `written` holds places
     * in the new text where the editor, not the person, wrote a mark character.
     */
    static changes(transaction: Transaction, written: number[] = []): ChangeSet | null {
        let watched = [...new Set([...OrphanSweep.#kept(transaction), ...written])];
        if (watched.length === 0) return null;
        let state = transaction.state;
        let all = ChangeSet.empty(state.doc.length);
        // One removal can leave another mark with no partner, so it looks until none is left.
        while (watched.length > 0) {
            // A mark in a part that was not read yet is not known to be stray.
            const current = ParsedState.upTo(state, Math.max(...watched));
            if (!current) break;
            const orphans = watched
                .filter(
                    (at) =>
                        OrphanSweep.SIGN.test(current.sliceDoc(at, at + 1)) &&
                        !OrphanSweep.#isMark(current, at) &&
                        !OrphanSweep.#isCode(current, at),
                )
                .sort((a, b) => a - b);
            if (orphans.length === 0) break;
            const change = current.changes(orphans.map((at) => ({ from: at, to: at + 1 })));
            const gone = new Set(orphans);
            watched = watched.filter((at) => !gone.has(at)).map((at) => change.mapPos(at, 1));
            all = all.compose(change);
            state = current.update({ changes: change, filter: false }).state;
        }
        return all.empty ? null : all;
    }

    // Where the marks that the edit did not remove are now.
    static #kept(transaction: Transaction): number[] {
        const touched: [number, number][] = [];
        transaction.changes.iterChangedRanges((from, to) => touched.push([from, to]));
        const start = transaction.startState;
        const last = Math.max(0, ...touched.map(([, to]) => to));
        const before = ParsedState.upTo(start, OrphanSweep.#paragraph(start, last, 1)) ?? start;
        // A pair can span the lines of a paragraph, so the whole paragraph is looked at.
        const marks = touched.flatMap(([from, to]) =>
            MarkSpans.marks(
                MarkSpans.around(
                    before,
                    OrphanSweep.#paragraph(before, from, -1),
                    OrphanSweep.#paragraph(before, to, 1),
                ),
            ),
        );
        const places: number[] = [];
        for (const [from, to] of marks) {
            for (let at = from; at < to; at += 1) {
                if (touched.some(([start, end]) => start <= at && at < end)) continue;
                places.push(transaction.changes.mapPos(at, 1));
            }
        }
        return places;
    }

    static #paragraph(state: EditorState, at: number, step: -1 | 1): number {
        const { doc } = state;
        let line = doc.lineAt(at);
        for (let next = line.number + step; next >= 1 && next <= doc.lines; next += step) {
            if (!doc.line(next).text.trim()) break;
            line = doc.line(next);
        }
        return step < 0 ? line.from : line.to;
    }

    // In a new block of code the signs of a mark are the text of the person.
    static #isCode(state: EditorState, at: number): boolean {
        let node = syntaxTree(state).resolveInner(at, 1);
        while (!OrphanSweep.CODE.test(node.name) && node.parent) node = node.parent;
        return OrphanSweep.CODE.test(node.name);
    }

    static #isMark(state: EditorState, at: number): boolean {
        return MarkSpans.marks(MarkSpans.around(state, at, at)).some(
            ([from, to]) => from <= at && at < to,
        );
    }
}
