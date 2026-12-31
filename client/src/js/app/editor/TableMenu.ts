import { StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { MENU_DIVIDER, type MenuEntry } from "../overlay/Menu";
import type { EditorMenu } from "./EditorMenu";
import type { CellPosition, TableBlock } from "./TableBlock";
import type { OpenCell } from "./TableCellField";
import { TableCellPlace } from "./TableCellPlace";
import type { SortDirection, TableChange, TableText } from "./TableText";

/** What the actions on a table ask of the tables of the note. */
export interface TableActionOwner {
    blocks(state: EditorState): readonly TableBlock[];
    blockAt(state: EditorState, at: number): TableBlock | undefined;
    openCell(state: EditorState): OpenCell | null;
    // Makes the changes as one step of the history, and opens the cell, if any, in the same step.
    change(
        view: EditorView,
        block: TableBlock,
        changes: TableChange[],
        cell: CellPosition | null,
    ): void;
    asText(from: number): void;
}

// The cell that an open menu is about. A part of it is null when a change took it away.
interface Target {
    at: number;
    row: number | null;
    column: number | null;
}

/**
 * The menus of a row and of a column, and what they do. The cell of an open menu follows the
 * changes of the note, so that an action never hits another row or column.
 */
export class TableMenu {
    static readonly #aim = StateEffect.define<Target>();

    readonly #target: StateField<Target | null> = StateField.define<Target | null>({
        create: () => null,
        update: (target, made) => {
            const aimed = made.effects.find((effect) => effect.is(TableMenu.#aim));
            if (aimed) return aimed.value as Target;
            if (!target || !made.docChanged) return target;
            // A person types only when the menu is closed again, so nothing has to follow.
            if (made.isUserEvent("input")) return null;
            const old = this.tables.blockAt(made.startState, target.at);
            if (!old) return null;
            const before = this.tables.blocks(made.startState);
            const blocks = this.tables.blocks(made.state);
            const follow = (row: number, column: number) =>
                TableCellPlace.follow(old, before, blocks, { row, column });
            const { row, column } = target;
            const across = column === null ? null : follow(0, column);
            const down = row === null ? null : (follow(row, column ?? 0) ?? follow(row, 0));
            const place = across ?? down;
            if (!place) return null;
            return { at: place.at, row: down?.row ?? null, column: across?.column ?? null };
        },
    });

    constructor(
        private readonly tables: TableActionOwner,
        private readonly menus: EditorMenu,
    ) {}

    extension(): Extension {
        return this.#target;
    }

    openColumn(view: EditorView, event: MouseEvent, block: TableBlock, cell: CellPosition): void {
        this.#aimAt(view, block, cell);
        const entries: MenuEntry[] = [
            {
                label: "Insert column left",
                icon: "back",
                pick: () => this.#insertColumn(view, 0),
            },
            {
                label: "Insert column right",
                icon: "forward",
                pick: () => this.#insertColumn(view, 1),
            },
            {
                label: "Sort by this column",
                icon: "check",
                glyph: "sort",
                pick: () => this.#sort(view),
            },
            this.#textEntry(view),
        ];
        if (block.read().columnCount > 1) {
            entries.push(MENU_DIVIDER, {
                label: "Delete column",
                icon: "trash",
                danger: true,
                pick: () => this.#deleteColumn(view),
            });
        }
        this.menus.openEntries(event, "Column", entries);
    }

    openRow(view: EditorView, event: MouseEvent, block: TableBlock, cell: CellPosition): void {
        this.#aimAt(view, block, cell);
        const head = cell.row === 0;
        const entries: MenuEntry[] = [];
        if (!head) {
            entries.push({
                label: "Insert row above",
                icon: "plus",
                pick: () => this.#insertRow(view, 0),
            });
        }
        entries.push(
            { label: "Insert row below", icon: "plus", pick: () => this.#insertRow(view, 1) },
            this.#textEntry(view),
        );
        if (!head) {
            entries.push(MENU_DIVIDER, {
                label: "Delete row",
                icon: "trash",
                danger: true,
                pick: () => this.#deleteRow(view),
            });
        }
        this.menus.openEntries(event, "Row", entries);
    }

    /** Sorts from the heading, where no cell opens that was not open before. */
    sort(view: EditorView, block: TableBlock, cell: CellPosition): void {
        this.#aimAt(view, block, cell);
        this.#sort(view, false);
    }

    /** A column at the end, with its head open. */
    addColumn(view: EditorView, block: TableBlock): void {
        const table = block.read();
        const column = table.columnCount;
        this.tables.change(view, block, table.insertColumn(column), { row: 0, column });
    }

    /** A row at the end, with its first cell open. */
    addRow(view: EditorView, block: TableBlock): void {
        const table = block.read();
        const row = table.rowCount;
        this.tables.change(view, block, table.insertRow(row), { row, column: 0 });
    }

    #aimAt(view: EditorView, block: TableBlock, { row, column }: CellPosition): void {
        view.dispatch({ effects: TableMenu.#aim.of({ at: block.from, row, column }) });
    }

    // Runs with the table and the cell of the menu as they are now, if the table is still there.
    #act(view: EditorView, run: (block: TableBlock, target: Target) => void): void {
        const target = view.state.field(this.#target, false);
        const block = target && this.tables.blockAt(view.state, target.at);
        if (target && block) run(block, target);
    }

    #textEntry(view: EditorView): MenuEntry {
        return {
            label: "Edit table as text",
            icon: "pencil",
            pick: () => this.#act(view, (block) => this.tables.asText(block.from)),
        };
    }

    #inColumn(
        view: EditorView,
        run: (block: TableBlock, table: TableText, cell: CellPosition) => void,
    ): void {
        this.#act(view, (block, { row, column }) => {
            if (column !== null) run(block, block.read(), { row: row ?? 0, column });
        });
    }

    #inRow(
        view: EditorView,
        run: (block: TableBlock, table: TableText, cell: CellPosition) => void,
    ): void {
        this.#act(view, (block, { row, column }) => {
            if (row !== null) run(block, block.read(), { row, column: column ?? 0 });
        });
    }

    #insertColumn(view: EditorView, after: 0 | 1): void {
        this.#inColumn(view, (block, table, { row, column }) => {
            const at = column + after;
            this.tables.change(view, block, table.insertColumn(at), { row, column: at });
        });
    }

    #insertRow(view: EditorView, after: 0 | 1): void {
        this.#inRow(view, (block, table, { row, column }) => {
            const at = row + after;
            this.tables.change(view, block, table.insertRow(at), { row: at, column });
        });
    }

    #deleteColumn(view: EditorView): void {
        this.#inColumn(view, (block, table, { row, column }) => {
            const nearest = Math.min(column, table.columnCount - 2);
            const cell = { row, column: nearest };
            this.tables.change(view, block, table.deleteColumn(column), cell);
        });
    }

    #deleteRow(view: EditorView): void {
        this.#inRow(view, (block, table, { row, column }) => {
            const nearest = Math.min(row, table.rowCount - 2);
            this.tables.change(view, block, table.deleteRow(row), { row: nearest, column });
        });
    }

    // A to Z, or Z to A when the rows are in that order already.
    #sort(view: EditorView, opens = true): void {
        this.#inColumn(view, (block, table, cell) => {
            const sorted = (direction: SortDirection) => table.sortBy(cell.column, direction);
            let changes = sorted("ascending");
            if (changes.length === 0) changes = sorted("descending");
            if (changes.length === 0) return;
            const open = this.tables.openCell(view.state);
            const here = open?.at === block.from ? open : null;
            if (!here && !opens) return this.tables.change(view, block, changes, null);
            const followed = here ?? cell;
            const row = TableMenu.#sortedRow(view, block, changes, followed.row);
            this.tables.change(view, block, changes, { row, column: followed.column });
        });
    }

    // Where a row is after the rows moved. Rows with the same text keep their order.
    static #sortedRow(
        view: EditorView,
        block: TableBlock,
        changes: TableChange[],
        row: number,
    ): number {
        if (row === 0) return 0;
        const after = view.state.changes(changes).apply(view.state.doc);
        const body = (text: string) => text.split("\n").slice(2);
        const before = body(block.text);
        const line = before[row - 1];
        let earlier = before.slice(0, row - 1).filter((other) => other === line).length;
        const moved = body(after.sliceString(block.start, block.to));
        return moved.findIndex((other) => other === line && earlier-- === 0) + 1;
    }
}
