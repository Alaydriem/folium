import type { EditorState } from "@codemirror/state";
import { LinkAt } from "./LinkAt";
import type { CellPosition, TableBlock } from "./TableBlock";
import { TableCells } from "./TableCells";

/** What the pointer is on in a cell that is not open. */
export class TableCellPointer {
    static position(cell: HTMLElement): CellPosition {
        return { row: Number(cell.dataset.row), column: Number(cell.dataset.column) };
    }

    // The place in the text of a cell that is nearest to the pointer.
    static caret(cell: HTMLElement, text: string, { clientX, clientY }: MouseEvent): number {
        const point = document.caretPositionFromPoint?.(clientX, clientY);
        const range = point ? null : document.caretRangeFromPoint?.(clientX, clientY);
        const node = point?.offsetNode ?? range?.startContainer;
        if (!node || !cell.contains(node)) return text.length;
        const before = document.createRange();
        before.setStart(cell, 0);
        before.setEnd(node, point?.offset ?? range!.startOffset);
        const wanted = before.toString().length;
        // The text has marks that the cell does not show.
        const shown = cell.textContent ?? "";
        const html = TableCells.html(text);
        let at = 0;
        for (let seen = 0; at < text.length && seen < wanted; at += 1) {
            if (html.some((element) => element.marks(at))) continue;
            if (text[at] === shown[seen]) seen += 1;
        }
        return at;
    }

    static link(
        state: EditorState,
        block: TableBlock,
        { row, column }: CellPosition,
        element: HTMLElement,
    ): LinkAt | null {
        const range = block.read().range(row, column);
        if (!range) return null;
        // The text of the cell has no backslash before a bar; the note has one.
        const written = state.sliceDoc(range.from, range.to);
        let at = 0;
        for (let shown = 0; shown < Number(element.dataset.at); shown += 1) {
            at += written.startsWith("\\|", at) ? 2 : 1;
        }
        return LinkAt.find(state, range.from + at + 1)?.unescaped() ?? null;
    }
}
