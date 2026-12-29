import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { TableCells } from "./TableCells";
import { TableText } from "./TableText";

/** A place of a cell in a table. Row 0 is the head. */
export interface CellPosition {
    row: number;
    column: number;
}

/**
 * One table of a note that shows as a table: one that is directly under the document, with the line
 * of column widths that Octarine writes above it.
 */
export class TableBlock {
    static readonly WIDTHS = /^[ \t]*<!--octarine-table-cols:.*-->[ \t]*$/;

    #read: TableText | null = null;

    constructor(
        // Where what the table replaces starts: the line of widths, or else the table.
        readonly from: number,
        // The first line of the table itself.
        readonly start: number,
        readonly to: number,
        // The lines of the table.
        readonly text: string,
    ) {}

    /**
     * The tables of the part of the note that is parsed. Where there were tables `before`, the
     * parser first gets to the end, so that a table does not go away because it is behind.
     */
    static all(state: EditorState, before: readonly TableBlock[] = []): TableBlock[] {
        const whole = before.length
            ? ensureSyntaxTree(state, state.doc.length, Number.POSITIVE_INFINITY)
            : null;
        const tree = whole ?? syntaxTree(state);
        const partial = tree.length < state.doc.length;
        const found: TableBlock[] = [];
        const cursor = tree.cursor();
        if (cursor.firstChild()) {
            do {
                if (cursor.name !== "Table" || (partial && cursor.to >= tree.length)) continue;
                found.push(TableBlock.#at(state, cursor.from, cursor.to));
            } while (cursor.nextSibling());
        }
        return found;
    }

    static #at(state: EditorState, from: number, to: number): TableBlock {
        const head = state.doc.lineAt(from);
        const end = state.doc.lineAt(to).to;
        const above = head.number > 1 ? state.doc.line(head.number - 1) : null;
        const start = above && TableBlock.WIDTHS.test(above.text) ? above.from : head.from;
        return new TableBlock(start, head.from, end, state.sliceDoc(head.from, end));
    }

    read(): TableText {
        return (this.#read ??= TableText.read(this.text, this.start));
    }

    /** True where the caret or the chosen words are in the table, and not only over or beside it. */
    holds(anchor: number, head: number): boolean {
        const low = Math.min(anchor, head);
        const high = Math.max(anchor, head);
        if (low === high) return this.from < low && low < this.to;
        return this.from <= low && high <= this.to && !(low === this.from && high === this.to);
    }

    /** The cell at a place of the note, or the nearest one of its row. */
    cellAt(state: EditorState, at: number): CellPosition {
        if (at < this.start) return { row: 0, column: 0 };
        const line = state.doc.lineAt(Math.min(at, this.to));
        const number = line.number - state.doc.lineAt(this.start).number;
        const { cells } = TableCells.parts(line.text);
        const inLine = cells.filter(({ slotFrom }) => slotFrom <= at - line.from).length - 1;
        return {
            row: Math.max(0, number - 1),
            column: Math.max(0, Math.min(inLine, this.read().columnCount - 1)),
        };
    }

    /** The cells of the head and the body rows, as text. */
    rows(): string[][] {
        const table = this.read();
        return Array.from({ length: table.rowCount }, (_, row) =>
            Array.from({ length: table.columnCount }, (_, column) => table.cell(row, column)),
        );
    }
}
