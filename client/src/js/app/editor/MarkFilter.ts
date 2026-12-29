import {
    EditorSelection,
    EditorState,
    type SelectionRange,
    type StateEffect,
    type Transaction,
    type TransactionSpec,
} from "@codemirror/state";
import { CopyRange } from "./CopyRange";
import { MarkRepair } from "./MarkRepair";
import { MarkSpans } from "./MarkSpans";
import { OrphanSweep } from "./OrphanSweep";
import { ParsedState } from "./ParsedState";
import type { Rewrite } from "./Rewrite";
import { TextDiff } from "./TextDiff";

/** The filter that every edit of the person goes through while the marks are hidden. */
export class MarkFilter {
    // The marks of a list as one match, or one sign of a format.
    private static readonly SIGNS = /\n[\s>]*(?:(?:[-+*]|\d{1,9}[.)])\s+)+|[*_`#~]/g;

    static readonly extension = EditorState.transactionFilter.of((transaction) =>
        MarkFilter.#filter(transaction),
    );

    static #filter(transaction: Transaction): TransactionSpec | readonly TransactionSpec[] {
        if (!transaction.docChanged || !MarkFilter.#edits(transaction)) return transaction;
        if (transaction.isUserEvent("move.drop")) return MarkFilter.#moved(transaction);

        const changes: [number, number, string][] = [];
        transaction.changes.iterChanges((from, to, _a, _b, inserted) => {
            changes.push([from, to, inserted.toString()]);
        });
        // A person who types a mark is making or breaking a format on purpose.
        const onPurpose = changes.some(
            ([, , insert]) => insert.length < 3 && /[*`_#~]/.test(insert),
        );
        if (onPurpose) return transaction;

        const found = changes.map(([from, to, insert]) =>
            // A line that moves takes its marks with it.
            transaction.isUserEvent("delete.marks") || transaction.isUserEvent("move.line")
                ? null
                : MarkRepair.rewrite(transaction, from, to, insert),
        );
        const rewritten = found.some((rewrite) => rewrite !== null);
        const spec = rewritten ? MarkFilter.#spec(transaction, changes, found) : null;
        const result = spec ? transaction.startState.update(spec, { filter: false }) : transaction;
        // The places are only right in the text that the rewrites made.
        const written = spec ? MarkFilter.#written(changes, found) : [];
        const orphans = OrphanSweep.changes(result, written);
        if (!orphans) return spec ?? transaction;
        return [spec ?? transaction, { changes: orphans, sequential: true }];
    }

    // Where the rewrites themselves put mark characters, in the new text.
    static #written(changes: [number, number, string][], found: (Rewrite | null)[]): number[] {
        const written: number[] = [];
        let shift = 0;
        changes.forEach(([from, to, insert], index) => {
            const rewrite = found[index] ?? { from, to, insert };
            if (found[index] && !/[*_`#~]/.test(insert)) {
                for (const match of rewrite.insert.matchAll(MarkFilter.SIGNS)) {
                    // The star of a list is no format mark.
                    if (match[0].length === 1) written.push(rewrite.from + shift + match.index);
                }
            }
            shift += rewrite.insert.length - (rewrite.to - rewrite.from);
        });
        return written;
    }

    static #edits(transaction: Transaction): boolean {
        if (transaction.isUserEvent("input.complete")) return false;
        return ["input", "delete", "move"].some((event) => transaction.isUserEvent(event));
    }

    // The rewrites as one transaction, or `null` when two of them would cross.
    static #spec(
        transaction: Transaction,
        changes: [number, number, string][],
        found: (Rewrite | null)[],
    ): TransactionSpec | null {
        const all = changes.map(([from, to, insert], index) => {
            return found[index] ?? { from, to, insert, cursor: from + insert.length };
        });
        for (let index = 1; index < all.length; index += 1) {
            if (all[index].from < all[index - 1].to) return null;
        }
        let shift = 0;
        let usual = 0;
        const effects: StateEffect<unknown>[] = [];
        // Where each change is in the text without the rewrites, and where its cursor goes.
        const places = all.map((rewrite, index) => {
            const [from, to, insert] = changes[index];
            const start = from + usual;
            const cursor = rewrite.cursor + shift;
            if (rewrite.carry) {
                const { at, close, mark } = rewrite.carry;
                const carry = { at: at + shift, close: close + shift, mark };
                effects.push(MarkRepair.carry.of(carry));
            }
            shift += rewrite.insert.length - (rewrite.to - rewrite.from);
            usual += insert.length - (to - from);
            return { start, end: start + insert.length, cursor, moved: shift - usual };
        });
        const place = (at: number): number => {
            const before = places.filter(({ end }) => end <= at).pop();
            return at + (before?.moved ?? 0);
        };
        // An edit can change more than what is at the cursors, such as the numbers of a list.
        const ranges = transaction.newSelection.ranges.map((range): SelectionRange => {
            if (!range.empty) return EditorSelection.range(place(range.anchor), place(range.head));
            const own = places.find(({ start, end }) => start <= range.head && range.head <= end);
            return EditorSelection.cursor(own ? own.cursor : place(range.head));
        });
        return {
            changes: all.map((rewrite) => MarkFilter.#narrow(transaction.startState, rewrite)),
            selection: EditorSelection.create(ranges, transaction.newSelection.mainIndex),
            effects,
            scrollIntoView: true,
            userEvent: transaction.isUserEvent("delete") ? "delete" : "input",
        };
    }

    // Text that the rewrite puts back as it was stays in place, so that its marks are still known.
    static #narrow(state: EditorState, { from, to, insert }: Rewrite) {
        const change = TextDiff.changes(state.sliceDoc(from, to), insert);
        let narrowed = { from, to: from, insert: "" };
        change.iterChanges((start, end, _a, _b, inserted) => {
            narrowed = { from: from + start, to: from + end, insert: inserted.toString() };
        });
        return narrowed;
    }

    // Dragged text takes its marks with it.
    static #moved(transaction: Transaction): TransactionSpec | readonly TransactionSpec[] {
        const state = ParsedState.of(transaction.startState);
        if (!state) return [];
        const source = state.selection.main;
        const whole = CopyRange.of(state, source.from, source.to);
        // Only marks were taken: the person sees nothing there to move.
        const shown = new Set(Array.from(whole.text, (_, at) => at));
        whole.marks.forEach((at) => shown.delete(at));
        if (shown.size === 0) return [];
        let drop: number | null = null;
        transaction.changes.iterChanges((from, _to, _a, _b, inserted) => {
            if (inserted.length > 0) drop = from;
        });
        if (drop === null) return transaction;
        const dropped: number = drop;
        // Nothing can be dropped inside a mark: it goes after it.
        const inside = MarkSpans.marks(MarkSpans.around(state, dropped, dropped)).find(
            ([from, to]) => dropped > from && dropped < to,
        );
        const at = inside ? inside[1] : dropped;
        if (at > whole.from && at < whole.to) return [];
        const removed = state.changes({ from: whole.from, to: whole.to });
        const target = removed.mapPos(at);
        // A heading mark means nothing inside a line, so it stays behind there.
        const startsLine = state.doc.lineAt(at).from === at;
        const headings = startsLine ? [] : [...whole.text.matchAll(/^#{1,6}(?:[ \t]+|$)/gm)];
        let text = whole.text;
        for (const { 0: mark, index } of [...headings].reverse()) {
            text = text.slice(0, index) + text.slice(index + mark.length);
        }
        const spec: TransactionSpec = {
            changes: [
                { from: whole.from, to: whole.to },
                { from: at, insert: text },
            ],
            selection: { anchor: target, head: target + text.length },
            userEvent: "move.drop",
        };
        const written = whole.marks
            .filter(
                (at) => !headings.some(({ 0: m, index }) => index <= at && at < index + m.length),
            )
            .map((at) => {
                const gone = headings.filter(({ index }) => index < at);
                return target + at - gone.reduce((sum, { 0: mark }) => sum + mark.length, 0);
            });
        const orphans = OrphanSweep.changes(state.update(spec, { filter: false }), written);
        return orphans ? [spec, { changes: orphans, sequential: true }] : spec;
    }
}
