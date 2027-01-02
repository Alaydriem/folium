import type { EditorView } from "@codemirror/view";
import { GlyphPaths } from "../../../components/look/parts/GlyphPaths";
import type { GlyphName } from "../../../components/look/parts/GlyphName";
import type { CellPosition, TableBlock } from "./TableBlock";
import type { TableActionOwner, TableMenu } from "./TableMenu";
import type { SortDirection } from "./TableText";

/** What the buttons of a table ask of the tables of the note. */
export interface TableHandlesOwner extends TableActionOwner {
    // Takes over what is still composed in the open cell.
    settle(): void;
}

interface Parts {
    column: HTMLButtonElement;
    row: HTMLButtonElement;
    sort: HTMLButtonElement;
    // The order that was read last, so that a scroll does not sort the rows again.
    order: { block: TableBlock; column: number; now: SortDirection | null } | null;
    strips: HTMLButtonElement[];
    open: CellPosition | null;
    hovered: CellPosition | null;
    resized: ResizeObserver | null;
}

/**
 * The handle of a row and of a column, the arrow that sorts, and the strips that add one. They are shown for the cell
 * under the pointer, or else for the open cell, and lie in space that the block keeps for them.
 */
export class TableHandles {
    // Half of the touch area of a handle.
    private static readonly REACH = 22;
    // The width of the arrow that sorts, and its space to the words.
    private static readonly ARROW = 18;
    private static readonly GAP = 6;

    readonly #parts = new WeakMap<HTMLElement, Parts>();

    constructor(
        readonly menu: TableMenu,
        private readonly tables: TableHandlesOwner,
    ) {}

    /** Puts the buttons into the block of a table. */
    add(view: EditorView, dom: HTMLElement): void {
        const parts: Parts = {
            column: this.#button(view, dom, "Column menu", "cm-table-column-handle", "more"),
            row: this.#button(view, dom, "Row menu", "cm-table-row-handle", "more"),
            sort: this.#button(view, dom, "Sort by this column", "cm-table-sort", "sort"),
            order: null,
            strips: [
                this.#button(view, dom, "Add a column", "cm-table-add-column", "plus"),
                this.#button(view, dom, "Add a row", "cm-table-add-row", "plus"),
            ],
            open: null,
            hovered: null,
            resized: null,
        };
        this.#parts.set(dom, parts);
        const scroll = dom.querySelector<HTMLElement>(".cm-table-scroll")!;
        scroll.addEventListener("scroll", () => this.#place(view, dom));
        // The columns get another width with the window.
        if (typeof ResizeObserver !== "undefined") {
            parts.resized = new ResizeObserver(() => this.#place(view, dom));
            parts.resized.observe(scroll.firstElementChild!);
        }
        dom.addEventListener("pointermove", (event) => {
            if (event.pointerType === "touch") return;
            const cell = (event.target as HTMLElement).closest<HTMLElement>("[data-row]");
            if (!cell) return;
            const row = Number(cell.dataset.row);
            const column = Number(cell.dataset.column);
            if (parts.hovered?.row === row && parts.hovered.column === column) return;
            parts.hovered = { row, column };
            this.#show(view, dom);
        });
        dom.addEventListener("pointerleave", () => {
            parts.hovered = null;
            this.#show(view, dom);
        });
    }

    update(view: EditorView, dom: HTMLElement, open: CellPosition | null): void {
        const parts = this.#parts.get(dom);
        if (!parts) return;
        // A cell that was opened with the keyboard wins over a pointer that rests.
        if (parts.open?.row !== open?.row || parts.open?.column !== open?.column) {
            parts.hovered = null;
        }
        parts.open = open && { row: open.row, column: open.column };
        this.#show(view, dom);
    }

    remove(dom: HTMLElement): void {
        this.#parts.get(dom)?.resized?.disconnect();
    }

    #button(
        view: EditorView,
        dom: HTMLElement,
        name: string,
        kind: string,
        glyph: GlyphName,
    ): HTMLButtonElement {
        const button = dom.appendChild(document.createElement("button"));
        button.type = "button";
        button.className = `${kind.includes("add") ? "cm-table-strip" : "cm-table-handle"} ${kind}`;
        button.setAttribute("aria-label", name);
        button.hidden = true;
        const namespace = "http://www.w3.org/2000/svg";
        const drawn = button.appendChild(document.createElementNS(namespace, "svg"));
        drawn.setAttribute("viewBox", "0 0 256 256");
        drawn.setAttribute("aria-hidden", "true");
        const path = drawn.appendChild(document.createElementNS(namespace, "path"));
        path.setAttribute("d", GlyphPaths.all[glyph]);
        // The focus and the keyboard of a phone stay in the open cell.
        button.addEventListener("mousedown", (event) => {
            event.preventDefault();
            event.stopPropagation();
        });
        button.addEventListener("click", (event) => this.#press(view, dom, name, event));
        return button;
    }

    #press(view: EditorView, dom: HTMLElement, name: string, event: MouseEvent): void {
        const cell = this.#cell(dom);
        this.tables.settle();
        const block = this.tables.blockAt(view.state, view.posAtDOM(dom));
        if (!block) return;
        if (name === "Add a column") return this.menu.addColumn(view, block);
        if (name === "Add a row") return this.menu.addRow(view, block);
        if (!cell) return;
        if (name === "Sort by this column") {
            this.menu.sort(view, block, cell);
            // A mouse leaves the focus in the note, for undo. A finger would raise the keyboard.
            const mouse = (event as PointerEvent).pointerType === "mouse";
            if (mouse && !this.tables.openCell(view.state)) view.focus();
        } else if (name === "Column menu") this.menu.openColumn(view, event, block, cell);
        else this.menu.openRow(view, event, block, cell);
    }

    // The cell that the handles are for.
    #cell(dom: HTMLElement): CellPosition | null {
        const parts = this.#parts.get(dom);
        const hovered = parts?.hovered;
        return hovered && TableHandles.#element(dom, hovered) ? hovered : (parts?.open ?? null);
    }

    static #element(dom: HTMLElement, { row, column }: CellPosition): HTMLElement | null {
        return dom.querySelector(`[data-row="${row}"][data-column="${column}"]`);
    }

    #show(view: EditorView, dom: HTMLElement): void {
        const parts = this.#parts.get(dom)!;
        const shown = this.#cell(dom) !== null;
        for (const button of [parts.column, parts.row, ...parts.strips]) button.hidden = !shown;
        // It shows when its place and the order of the rows are known.
        if (!shown) parts.sort.hidden = true;
        if (shown) this.#place(view, dom);
    }

    // The order of the rows by the column of the arrow, or nothing where there is none to change.
    #order(view: EditorView, dom: HTMLElement, column: number): SortDirection | "none" | null {
        const parts = this.#parts.get(dom);
        const block = this.tables.blockAt(view.state, view.posAtDOM(dom));
        if (!parts || !block || view.state.readOnly) return null;
        if (parts.order?.block !== block || parts.order.column !== column) {
            parts.order = { block, column, now: block.read().order(column) };
        }
        return block.read().rowCount > 2 ? (parts.order.now ?? "none") : null;
    }

    // The column handle goes over its column and the row handle beside its row.
    #place(view: EditorView, dom: HTMLElement): void {
        view.requestMeasure({
            key: dom,
            read: () => {
                const position = this.#cell(dom);
                const cell = position && TableHandles.#element(dom, position);
                if (!cell) return null;
                const head = TableHandles.#element(dom, { row: 0, column: position.column })!;
                const heading = head.getBoundingClientRect();
                const words =
                    head.querySelector(".cm-cell-sizer") ??
                    head.querySelector(".cm-cell-text") ??
                    head;
                // Beside its words, or in the empty edge of a heading that is full.
                const arrow = Math.min(
                    words.getBoundingClientRect().right + TableHandles.GAP,
                    heading.right - TableHandles.ARROW,
                );
                const block = dom.getBoundingClientRect();
                const scroll = dom.querySelector(".cm-table-scroll")!.getBoundingClientRect();
                const box = cell.getBoundingClientRect();
                const middle = box.left + box.width / 2;
                return {
                    width: scroll.width,
                    // Its touch area stays in the block, so that the page does not get wider.
                    left: Math.max(
                        TableHandles.REACH,
                        Math.min(middle - block.left, block.width - TableHandles.REACH),
                    ),
                    top: box.top + box.height / 2 - block.top,
                    // A column that is scrolled out of sight has no handle.
                    away: scroll.width > 0 && (middle < scroll.left || middle > scroll.right),
                    sort: {
                        order: this.#order(view, dom, position.column),
                        left: arrow - block.left,
                        top: heading.top + heading.height / 2 - block.top,
                        away:
                            scroll.width > 0 &&
                            (arrow < scroll.left || arrow + TableHandles.ARROW > scroll.right + 1),
                    },
                };
            },
            write: (place) => {
                const parts = this.#parts.get(dom);
                if (!place || !parts) return;
                // The strips lie at the edge of the table, which can end before the note does.
                if (place.width > 0) dom.style.setProperty("--table-width", `${place.width}px`);
                parts.column.style.left = `${place.left}px`;
                parts.column.style.visibility = place.away ? "hidden" : "";
                parts.row.style.top = `${place.top}px`;
                const { order, left, top, away } = place.sort;
                parts.sort.hidden = order === null || this.#cell(dom) === null;
                parts.sort.style.left = `${left}px`;
                parts.sort.style.top = `${top}px`;
                parts.sort.style.visibility = away ? "hidden" : "";
                parts.sort.dataset.order = order ?? "none";
                parts.sort.title = order === "ascending" ? "Sort Z to A" : "Sort A to Z";
                const glyph = !order || order === "none" ? "sort" : order;
                parts.sort.querySelector("path")!.setAttribute("d", GlyphPaths.all[glyph]);
            },
        });
    }
}
