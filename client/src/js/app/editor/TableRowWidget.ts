import { WidgetType } from "@codemirror/view";
import { TableCells } from "./TableCells";

export class TableRowWidget extends WidgetType {
    constructor(
        private readonly line: string,
        private readonly header: boolean,
        private readonly gone: (raw: string) => boolean,
        // Another number when a file of a link is gone or back.
        private readonly flips: number,
    ) {
        super();
    }

    eq(other: TableRowWidget): boolean {
        return (
            other.line === this.line && other.header === this.header && other.flips === this.flips
        );
    }

    toDOM(): HTMLElement {
        const row = document.createElement("span");
        row.className = this.header ? "cm-table-row cm-table-head" : "cm-table-row";
        for (const cell of TableCells.split(this.line)) {
            const element = document.createElement("span");
            TableCells.render(cell, element, this.gone);
            row.append(element);
        }
        return row;
    }

    ignoreEvent(): boolean {
        return false;
    }
}
