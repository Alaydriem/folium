import { indentLess } from "@codemirror/commands";
import {
    EditorSelection,
    EditorState,
    type Transaction,
    type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { ParsedState } from "./ParsedState";

/** The hidden mark of a list line: a bullet, a box, or both. It is one thing for the caret. */
export class ListMark {
    static readonly extension = EditorState.transactionFilter.of((transaction) =>
        ListMark.#caret(transaction),
    );

    private constructor(
        readonly line: number,
        readonly from: number,
        // Where the first word starts.
        readonly open: number,
        // True when nothing but space is before the mark.
        readonly first: boolean,
    ) {}

    /** The hidden mark on the line of `at`, or null. */
    static at(state: EditorState, at: number): ListMark | null {
        const line = state.doc.lineAt(at);
        let from = -1;
        let open = -1;
        ParsedState.tree(state)?.iterate({
            from: line.from,
            to: line.to,
            enter: ({ name, from: start, to: end, node }) => {
                if (start < line.from) return;
                const bullet = name === "ListMark" && node.parent?.parent?.name === "BulletList";
                if (!bullet && name !== "TaskMarker") return;
                const spaced = state.sliceDoc(end, end + 1) === " ";
                if (bullet && !spaced) return;
                if (from < 0) from = start;
                open = spaced ? end + 1 : end;
            },
        });
        if (from < 0) return null;
        const first = state.sliceDoc(line.from, from).trim() === "";
        return new ListMark(line.from, from, open, first);
    }

    /** At the first word there is no place further to the left on the line. */
    static home(view: EditorView): boolean {
        return ListMark.#here(view)?.first ?? false;
    }

    /** At the first word: one level out, or away with the mark. */
    static erase(view: EditorView): boolean {
        const mark = ListMark.#here(view);
        if (!mark || view.state.readOnly) return false;
        if (mark.first && mark.from > mark.line) return indentLess(view);
        view.dispatch({
            changes: { from: mark.from, to: mark.open },
            userEvent: "delete.marks",
            scrollIntoView: true,
        });
        return true;
    }

    // The mark that ends at the one cursor.
    static #here(view: EditorView): ListMark | null {
        const { main, ranges } = view.state.selection;
        if (ranges.length > 1 || !main.empty) return null;
        const mark = ListMark.at(view.state, main.head);
        return mark?.open === main.head ? mark : null;
    }

    // A cursor never stops before or inside a mark that the person cannot see.
    static #caret(transaction: Transaction): TransactionSpec | readonly TransactionSpec[] {
        if (!transaction.isUserEvent("select") || transaction.docChanged) return transaction;
        const { startState: state, newSelection } = transaction;
        const { ranges, mainIndex } = newSelection;
        const pointer = transaction.isUserEvent("select.pointer");
        const placed = ranges.map((range, index) => {
            if (!range.empty) return range;
            const mark = ListMark.at(state, range.head);
            if (!mark) return range;
            const inside = range.head > mark.from && range.head < mark.open;
            const before = mark.first && range.head >= mark.line && range.head <= mark.from;
            if (!inside && !before) return range;
            const left = !pointer && state.selection.ranges[index]?.head === mark.open;
            if (!left) return EditorSelection.cursor(mark.open);
            if (!mark.first) return EditorSelection.cursor(mark.from);
            return EditorSelection.cursor(mark.line > 0 ? mark.line - 1 : mark.open);
        });
        if (placed.every((range, index) => range.eq(ranges[index]))) return transaction;
        return [
            transaction,
            { selection: EditorSelection.create(placed, mainIndex), sequential: true },
        ];
    }
}
