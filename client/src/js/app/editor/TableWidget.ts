import { WidgetType, type EditorView } from "@codemirror/view";
import type { HtmlDrawingOwner } from "../html/HtmlDrawingOwner";
import type { CellPosition, TableBlock } from "./TableBlock";
import type { OpenCell, TableCellField } from "./TableCellField";
import type { TableHandles } from "./TableHandles";
import { TableCellFloor } from "./TableCellFloor";
import { TableCells } from "./TableCells";

/** What a table on the screen asks of its editor. */
export interface TableWidgetOwner {
    readonly field: TableCellField;
    readonly handles: TableHandles;
    missing(raw: string): boolean;
    drawingOwner(view: EditorView): HtmlDrawingOwner;
    press(view: EditorView, dom: HTMLElement, event: MouseEvent): void;
    menu(view: EditorView, dom: HTMLElement, event: MouseEvent): void;
}

/** A table of a note as a table. At most one of its cells holds the field. */
export class TableWidget extends WidgetType {
    constructor(
        private readonly owner: TableWidgetOwner,
        private readonly block: TableBlock,
        private readonly open: OpenCell | null,
        private readonly found: CellPosition | null,
        private readonly answers: number,
    ) {
        super();
    }

    eq(other: TableWidget): boolean {
        const { open, found } = this;
        return (
            other.block.text === this.block.text &&
            other.answers === this.answers &&
            other.open?.serial === open?.serial &&
            other.open?.reset === open?.reset &&
            other.open?.outside === open?.outside &&
            other.open?.row === open?.row &&
            other.open?.column === open?.column &&
            other.found?.row === found?.row &&
            other.found?.column === found?.column
        );
    }

    toDOM(view: EditorView): HTMLElement {
        const block = document.createElement("div");
        block.className = "cm-table-block";
        const scroll = block.appendChild(document.createElement("div"));
        scroll.className = "cm-table-scroll";
        const table = scroll.appendChild(document.createElement("table"));
        table.className = "cm-table";
        table.append(document.createElement("tbody"));
        block.addEventListener("mousedown", (event) => this.owner.press(view, block, event));
        block.addEventListener("contextmenu", (event) => this.owner.menu(view, block, event));
        this.#fill(block, view);
        if (!view.state.readOnly) this.owner.handles.add(view, block);
        this.owner.handles.update(view, block, this.open);
        return block;
    }

    // Cells that stay are changed in place, so that the open field keeps its focus and its caret.
    updateDOM(dom: HTMLElement, view: EditorView): boolean {
        if (!dom.classList.contains("cm-table-block")) return false;
        this.#fill(dom, view);
        this.owner.handles.update(view, dom, this.open);
        return true;
    }

    destroy(dom: HTMLElement): void {
        this.owner.handles.remove(dom);
    }

    ignoreEvent(): boolean {
        return true;
    }

    #fill(dom: HTMLElement, view: EditorView): void {
        const read = this.block.read();
        const body = dom.querySelector("tbody")!;
        while (body.children.length > read.rowCount) body.lastElementChild!.remove();
        while (body.children.length < read.rowCount) body.append(document.createElement("tr"));
        for (let row = 0; row < read.rowCount; row += 1) {
            const line = body.children[row];
            while (line.children.length > read.columnCount) line.lastElementChild!.remove();
            while (line.children.length < read.columnCount) {
                const cell = document.createElement(row === 0 ? "th" : "td");
                cell.dataset.row = String(row);
                cell.dataset.column = String(line.children.length);
                line.append(cell);
            }
            for (let column = 0; column < read.columnCount; column += 1) {
                this.#cell(line.children[column] as HTMLElement, row, column, view);
            }
        }
    }

    #cell(cell: HTMLElement, row: number, column: number, view: EditorView): void {
        const { open, found, owner } = this;
        const here = open?.row === row && open.column === column;
        const text = this.block.read().cell(row, column);
        cell.classList.toggle("cm-cell-open", here);
        cell.classList.toggle("cm-cell-column", row === 0 && open?.column === column);
        cell.classList.toggle("cm-cell-found", found?.row === row && found.column === column);
        // The drawn words stay in an open cell too, out of sight, so that no column moves.
        if (cell.dataset.text !== text || cell.dataset.answers !== String(this.answers)) {
            cell.dataset.text = text;
            cell.dataset.answers = String(this.answers);
            const shown = document.createElement("div");
            shown.className = "cm-cell-text";
            TableCells.render(text, shown, (raw) => owner.missing(raw), owner.drawingOwner(view));
            for (const old of cell.querySelectorAll(".cm-cell-text, .cm-cell-floor")) old.remove();
            cell.append(shown, TableCellFloor.of(shown));
        }
        const field = owner.field.element;
        if (here) {
            if (field.parentElement !== cell) cell.prepend(field);
            owner.field.show(open, text);
        } else if (field.parentElement === cell) {
            field.remove();
        }
    }
}
