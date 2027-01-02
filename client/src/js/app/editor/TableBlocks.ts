import { isolateHistory, redo, undo } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { openSearchPanel } from "@codemirror/search";
import {
    Annotation,
    EditorState,
    Prec,
    StateEffect,
    StateField,
    type Extension,
    type Transaction,
    type TransactionSpec,
} from "@codemirror/state";
import {
    Decoration,
    EditorView,
    keymap,
    ViewPlugin,
    type DecorationSet,
    type ViewUpdate,
} from "@codemirror/view";
import type { HtmlDrawingOwner } from "../html/HtmlDrawingOwner";
import { EmbedBlocks } from "./EmbedBlocks";
import type { EditorMenu } from "./EditorMenu";
import { EmbedSelector } from "./EmbedSelector";
import type { LinkOpener } from "./LinkOpener";
import { NoteOrigin } from "./NoteOrigin";
import { TableBlock, type CellPosition } from "./TableBlock";
import {
    TableCellField,
    type CellDirection,
    type OpenCell,
    type TableCellActions,
} from "./TableCellField";
import { TableCellPlace } from "./TableCellPlace";
import { TableCellPointer } from "./TableCellPointer";
import { TableGuard } from "./TableGuard";
import { TableHandles } from "./TableHandles";
import { TableMenu, type TableActionOwner } from "./TableMenu";
import type { TableChange } from "./TableText";
import { TableWidget, type TableWidgetOwner } from "./TableWidget";

interface TableState {
    blocks: TableBlock[];
    open: OpenCell | null;
    // Where the block starts that shows as text.
    text: number | null;
    serial: number;
    // Raised when a file that a link names is gone or back, so that the cells are drawn anew.
    answers: number;
    shown: DecorationSet;
}

type Opening = Pick<OpenCell, "at" | "row" | "column" | "select">;

/**
 * The tables of a note as blocks, and the one cell that is open. Each letter that is typed in a
 * cell is a change of that cell in the note.
 */
export class TableBlocks implements TableWidgetOwner, TableCellActions, TableActionOwner {
    static readonly #open = StateEffect.define<Opening>();
    static readonly #close = StateEffect.define<null>();
    static readonly #asText = StateEffect.define<number>();
    // Marks what a table does itself.
    static readonly #own = Annotation.define<boolean>();

    readonly field: TableCellField = new TableCellField(this);
    readonly handles: TableHandles;
    #state: StateField<TableState> | null = null;
    #view: EditorView | null = null;
    // True when the field had the focus before the screen changed.
    #focused = false;
    // The last cell that was written to, as it was since the last change from outside.
    #written = "";

    constructor(
        private readonly links: LinkOpener,
        private readonly menus: EditorMenu,
        private readonly failed: (message: string) => void,
        // The focus left a cell.
        private readonly gone: () => void,
        // Whether a link of a cell names a file that is not there.
        readonly missing: (raw: string) => boolean,
        readonly drawingOwner: (view: EditorView) => HtmlDrawingOwner,
    ) {
        this.handles = new TableHandles(new TableMenu(this, menus), this);
    }

    extension(): Extension {
        const field = this.#field();
        const holder = ViewPlugin.define((view) => {
            this.#view = view;
            return {
                update: () => {
                    this.#focused = document.activeElement === this.field.input;
                },
            };
        });
        return [
            field,
            holder,
            this.handles.menu.extension(),
            Prec.highest(EditorState.transactionFilter.of((made) => this.#filter(made))),
            Prec.highest(
                keymap.of([
                    { key: "ArrowDown", run: (view) => this.#step(view, 1) },
                    { key: "ArrowUp", run: (view) => this.#step(view, -1) },
                    { key: "Alt-ArrowDown", run: (view) => this.#walled(view, 1) },
                    { key: "Alt-ArrowUp", run: (view) => this.#walled(view, -1) },
                ]),
            ),
            EditorView.atomicRanges.of((view) => view.state.field(field).shown),
            EditorView.updateListener.of((update) => this.#updated(update)),
        ];
    }

    /** True where a table is not drawn as a block, so that its text is on the screen. */
    isText(state: EditorState, at: number): boolean {
        const value = state.field(this.#field(), false);
        return !value?.blocks.some(
            (block) => block.from <= at && at <= block.to && block.from !== value.text,
        );
    }

    /** Which table shows as text. */
    textShown(state: EditorState): number | null {
        return state.field(this.#field(), false)?.text ?? null;
    }

    /** Shows the table at this place as text, until the caret leaves it. */
    asText(from: number): void {
        const view = this.#view;
        if (!view) return;
        const block = this.blockAt(view.state, from);
        if (!block) return;
        view.dispatch({
            effects: TableBlocks.#asText.of(block.from),
            selection: { anchor: block.start },
            annotations: TableBlocks.#own.of(true),
            scrollIntoView: true,
        });
        view.focus();
    }

    blocks(state: EditorState): readonly TableBlock[] {
        return state.field(this.#field()).blocks;
    }

    blockAt(state: EditorState, at: number): TableBlock | undefined {
        return this.blocks(state).find((block) => block.from <= at && at <= block.to);
    }

    openCell(state: EditorState): OpenCell | null {
        return state.field(this.#field()).open;
    }

    settle(): void {
        this.field.settle();
    }

    change(
        view: EditorView,
        block: TableBlock,
        changes: TableChange[],
        cell: CellPosition | null,
    ): void {
        if (changes.length === 0 || view.state.readOnly) return;
        view.dispatch({
            changes,
            ...(cell && {
                effects: TableBlocks.#open.of({ at: block.from, ...cell, select: null }),
                selection: { anchor: block.from },
            }),
            annotations: [TableBlocks.#own.of(true), isolateHistory.of("full")],
            userEvent: "input",
            filter: false,
        });
    }

    write(value: string, userEvent: string): void {
        this.#with((view, block, open) => {
            const changes = block.read().setCell(open.row, open.column, value);
            if (changes.length === 0) return;
            // The first letter in a cell starts a step of its own in the history, and so does
            // the first one after a change from outside.
            const cell = `${open.serial}.${open.outside}`;
            const first = this.#written !== cell;
            this.#written = cell;
            view.dispatch({
                changes,
                userEvent,
                annotations: [
                    TableBlocks.#own.of(true),
                    ...(first ? [isolateHistory.of("before")] : []),
                ],
                // The filters that keep hidden marks right would rewrite the text of the cell.
                filter: false,
            });
            view.requestMeasure();
        });
    }

    tab(back: boolean): void {
        this.#with((view, block, { row, column }) => {
            const table = block.read();
            const place = row * table.columnCount + column + (back ? -1 : 1);
            if (place < 0) return;
            const next = {
                row: Math.floor(place / table.columnCount),
                column: place % table.columnCount,
            };
            if (next.row < table.rowCount) return this.#openAt(view, block, next);
            view.dispatch({
                changes: table.insertRow(table.rowCount),
                effects: TableBlocks.#open.of({ at: block.from, ...next, select: null }),
                annotations: TableBlocks.#own.of(true),
                userEvent: "input",
                filter: false,
            });
        });
    }

    enter(back: boolean): void {
        this.#with((view, block, { row, column }) => {
            const next = row + (back ? -1 : 1);
            if (next < 0) return;
            if (next >= block.read().rowCount) return this.#leave(view, block, 1);
            this.#openAt(view, block, { row: next, column });
        });
    }

    escape(): void {
        this.#with((view, block) => this.#leave(view, block, 1));
    }

    arrow(direction: CellDirection): void {
        this.#with((view, block, { row, column }) => {
            const table = block.read();
            const next = {
                row: row + (direction === "up" ? -1 : direction === "down" ? 1 : 0),
                column: column + (direction === "left" ? -1 : direction === "right" ? 1 : 0),
            };
            if (next.row < 0 || next.column < 0) return this.#leave(view, block, -1);
            if (next.row >= table.rowCount || next.column >= table.columnCount) {
                return this.#leave(view, block, 1);
            }
            this.#openAt(view, block, next, direction === "right" ? [0, 0] : null);
        });
    }

    undo(): void {
        if (this.#view) undo(this.#view);
    }

    redo(): void {
        if (this.#view) redo(this.#view);
    }

    search(): void {
        if (this.#view) openSearchPanel(this.#view);
    }

    refuse(): void {
        this.failed("A table cell takes text only.");
    }

    left(): void {
        this.gone();
    }

    press(view: EditorView, dom: HTMLElement, event: MouseEvent): void {
        const target = event.target as HTMLElement;
        if (event.button !== 0 || target === this.field.input) return;
        // The browser would move the focus and select the words of the table.
        event.preventDefault();
        const block = this.blockAt(view.state, view.posAtDOM(dom));
        const cell = target.closest<HTMLElement>("[data-row]");
        // Beside or under a table that ends before the note does.
        if (target === dom && this.openCell(view.state)) return this.escape();
        if (!block || !cell) return;
        const position = TableCellPointer.position(cell);
        const link = target.closest<HTMLElement>(".cm-link");
        if (link && !event.shiftKey) {
            const found = TableCellPointer.link(view.state, block, position, link);
            if (!found) return;
            const newTab = event.ctrlKey || event.metaKey;
            void this.links.follow(found, newTab, event);
        } else if (event.shiftKey) {
            const { anchor } = view.state.selection.main;
            const head = anchor <= block.from ? block.to : block.from;
            view.dispatch({ selection: { anchor, head }, userEvent: "select.pointer" });
            view.focus();
        } else if (cell.contains(this.field.element)) {
            this.field.focus();
        } else if (!view.state.readOnly) {
            const text = block.read().cell(position.row, position.column);
            const at = TableCellPointer.caret(cell, text, event);
            this.#openAt(view, block, position, [at, at]);
        }
    }

    menu(view: EditorView, dom: HTMLElement, event: MouseEvent): void {
        const target = event.target as HTMLElement;
        // The field keeps the menu of the system, and so does a held finger.
        if (target === this.field.input || (event as PointerEvent).pointerType === "touch") return;
        event.preventDefault();
        event.stopPropagation();
        const block = this.blockAt(view.state, view.posAtDOM(dom));
        const cell = target.closest<HTMLElement>("[data-row]");
        if (!block || !cell) return;
        const position = TableCellPointer.position(cell);
        const element = target.closest<HTMLElement>(".cm-link");
        const link = element && TableCellPointer.link(view.state, block, position, element);
        const { from, to, empty } = view.state.selection.main;
        if (link) this.menus.openLink(view, event, link);
        else if (!empty && from <= block.from && to >= block.to) this.menus.openText(view, event);
        else if (!view.state.readOnly) this.#openAt(view, block, position);
    }

    #field(): StateField<TableState> {
        return (this.#state ??= StateField.define<TableState>({
            create: (state) => {
                const blocks = TableBlock.all(state);
                const value = { blocks, open: null, text: null, serial: 0, answers: 0 };
                return { ...value, shown: this.#draw(state, value) };
            },
            update: (value, made) => this.#next(value, made),
            provide: (field) => EditorView.decorations.from(field, (value) => value.shown),
        }));
    }

    #next(value: TableState, made: Transaction): TableState {
        const { state } = made;
        const grown = syntaxTree(made.startState) !== syntaxTree(state);
        const opening = made.effects.find((effect) => effect.is(TableBlocks.#open));
        const closing = made.effects.some((effect) => effect.is(TableBlocks.#close));
        const texted = made.effects.find((effect) => effect.is(TableBlocks.#asText));
        const answered = made.effects.some((effect) => effect.is(EmbedBlocks.answered));
        const told = opening || closing || texted || answered;
        if (!made.docChanged && !grown && !made.selection && !told) return value;

        const blocks =
            made.docChanged || grown ? TableBlock.all(state, value.blocks) : value.blocks;
        let { serial } = value;
        let open = value.open;
        if (opening) {
            serial += 1;
            open = { ...(opening.value as Opening), serial, reset: 0, outside: 0 };
        } else if (closing) {
            open = null;
        } else if (open) {
            open = this.#kept(value, open, blocks, made);
        }
        const next = {
            blocks,
            open,
            serial,
            answers: value.answers + (answered ? 1 : 0),
            text: this.#textAfter(value, blocks, made, open),
        };
        if (texted) next.text = texted.value as number;
        return { ...next, shown: this.#draw(state, next) };
    }

    // The open cell after a change or a move of the caret that it did not ask for.
    #kept(
        value: TableState,
        open: OpenCell,
        blocks: TableBlock[],
        made: Transaction,
    ): OpenCell | null {
        const own = made.annotation(TableBlocks.#own);
        const history = made.isUserEvent("undo") || made.isUserEvent("redo");
        // The caret of the note went somewhere else.
        if (made.selection && !own && !history) return null;
        const holds = (at: number) => blocks.find((block) => block.from <= at && at <= block.to);
        if (!made.docChanged || own) {
            const block = holds(made.changes.mapPos(open.at, -1));
            return block ? { ...open, at: block.from } : null;
        }
        const old = value.blocks.find((block) => block.from === open.at);
        let place = old ? TableCellPlace.follow(old, value.blocks, blocks, open) : null;
        if (history) {
            // The cell that the step changed is the one to look at.
            let changed: number | null = null;
            made.changes.iterChangedRanges((_a, _b, _from, to) => (changed ??= to));
            const block = holds(changed!);
            if (block) place = { at: block.from, ...block.cellAt(made.state, changed!) };
        }
        if (!place) return null;
        const outside = made.annotation(NoteOrigin.fromDisk);
        return {
            ...open,
            ...place,
            reset: open.reset + (outside ? 0 : 1),
            outside: open.outside + (outside ? 1 : 0),
        };
    }

    // A table that the person writes by hand stays text until the caret leaves it.
    #textAfter(
        value: TableState,
        blocks: TableBlock[],
        made: Transaction,
        open: OpenCell | null,
    ): number | null {
        const { state } = made;
        const { head, empty } = state.selection.main;
        let text = value.text === null ? null : made.changes.mapPos(value.text, -1);
        const typed = ["input", "delete", "undo", "redo", "move"].some((event) =>
            made.isUserEvent(event),
        );
        if (made.docChanged && typed && empty && !open && !made.annotation(TableBlocks.#own)) {
            made.changes.iterChangedRanges((_a, _b, from, to) => {
                const block = blocks.find((found) =>
                    from < to
                        ? from < found.to && to > found.from
                        : found.from < from && from <= found.to,
                );
                if (block && block.from < head && head <= block.to) text = block.from;
            });
        }
        if (text === null) return null;
        const at = text;
        const block = blocks.find((found) => found.from <= at && at <= found.to);
        if (!block) return null;
        // The empty line under it is where the next row is typed.
        const line = state.doc.lineAt(head);
        const under = line.length === 0 && line.from === block.to + 1;
        return (block.from <= head && head <= block.to) || under ? block.from : null;
    }

    #draw(state: EditorState, value: Omit<TableState, "shown">): DecorationSet {
        const { anchor, head } = state.selection.main;
        return Decoration.set(
            value.blocks
                .filter((block) => block.from !== value.text)
                .map((block) => {
                    const open = value.open?.at === block.from ? value.open : null;
                    const found =
                        !open && block.holds(anchor, head) ? block.cellAt(state, head) : null;
                    const widget = new TableWidget(this, block, open, found, value.answers);
                    return Decoration.replace({ widget, block: true }).range(block.from, block.to);
                }),
        );
    }

    // Tables that show as text take every edit as it is.
    #filter(made: Transaction): Transaction | TransactionSpec | readonly TransactionSpec[] {
        if (!made.docChanged) return made;
        const value = made.startState.field(this.#field(), false);
        const blocks = value?.blocks.filter((block) => block.from !== value.text) ?? [];
        return TableGuard.filter(made, blocks, (at, cell) => ({
            effects: TableBlocks.#open.of({ at, ...cell, select: null }),
            selection: { anchor: at },
            annotations: TableBlocks.#own.of(true),
        }));
    }

    // Arrow down or up from the line beside a table goes into it.
    #step(view: EditorView, down: 1 | -1): boolean {
        const { state } = view;
        const value = state.field(this.#field());
        const { main, ranges } = state.selection;
        if (state.readOnly || ranges.length > 1 || !main.empty) return false;
        const line = state.doc.lineAt(main.head);
        const block = value.blocks.find((found) => {
            if (found.from === value.text) return false;
            const edge = down > 0 ? found.from : found.to;
            const beside = down > 0 ? line.to + 1 : line.from - 1;
            return main.head === edge || edge === beside;
        });
        if (!block) return false;
        const edge = down > 0 ? block.from : block.to;
        if (main.head !== edge && !EmbedSelector.onEdgeRow(view, down)) return false;
        const row = down > 0 ? 0 : block.read().rowCount - 1;
        this.#openAt(view, block, { row, column: 0 });
        return true;
    }

    // True where moved lines would go into a table that is drawn, so that they stay.
    #walled({ state }: EditorView, down: 1 | -1): boolean {
        const value = state.field(this.#field());
        const { doc } = state;
        const table = (number: number) => {
            if (number < 1 || number > doc.lines) return false;
            const { from } = doc.line(number);
            return value.blocks.some(
                (block) => block.from !== value.text && block.from <= from && from <= block.to,
            );
        };
        return state.selection.ranges.some(({ from, to }) => {
            const first = doc.lineAt(from).number;
            const last = doc.lineAt(to).number;
            // A table that goes along with its lines stays whole.
            if (table(first) || table(last)) return false;
            const beside = down > 0 ? last + 1 : first - 1;
            if (table(beside)) return true;
            // From the empty line beside a table, the line on the other side would come against it.
            const other = down > 0 ? first - 1 : last + 1;
            const empty = doc.sliceString(doc.line(first).from, doc.line(last).to).trim() === "";
            const comes = beside >= 1 && beside <= doc.lines && doc.line(beside).length > 0;
            if (empty && comes && table(other)) return true;
            // A line directly under a table is a row of it.
            if (down > 0 || beside < 1 || doc.line(beside).length > 0) return false;
            return table(beside - 1);
        });
    }

    // Runs with the open cell and its table, when there is one.
    #with(run: (view: EditorView, block: TableBlock, open: OpenCell) => void): void {
        const view = this.#view;
        const open = view?.state.field(this.#field()).open;
        if (!view || !open) return;
        const block = this.blockAt(view.state, open.at);
        if (block) run(view, block, open);
    }

    #openAt(
        view: EditorView,
        block: TableBlock,
        position: CellPosition,
        select: Opening["select"] = null,
    ): void {
        view.dispatch({
            effects: TableBlocks.#open.of({ at: block.from, ...position, select }),
            // The caret of the note waits at the table while a cell is open.
            selection: { anchor: block.from },
            annotations: TableBlocks.#own.of(true),
        });
    }

    #leave(view: EditorView, block: TableBlock, toward: 1 | -1): void {
        const anchor =
            toward > 0
                ? Math.min(block.to + 1, view.state.doc.length)
                : Math.max(block.from - 1, 0);
        view.dispatch({
            effects: TableBlocks.#close.of(null),
            selection: { anchor },
            annotations: TableBlocks.#own.of(true),
            scrollIntoView: true,
            userEvent: "select",
        });
        view.focus();
    }

    #updated(update: ViewUpdate): void {
        const { view, state } = update;
        const now = state.field(this.#field());
        const before = update.startState.field(this.#field(), false);
        const { open } = now;
        if (open) {
            const fresh = open.serial !== before?.open?.serial;
            if (!fresh && update.focusChanged && view.hasFocus) {
                view.dispatch({ effects: TableBlocks.#close.of(null) });
                return;
            }
            if (fresh || this.#focused) this.field.focus();
            return;
        }
        const outside = update.transactions.some((made) => made.annotation(NoteOrigin.fromDisk));
        if (before?.open && outside) {
            // What the person types next has no place to go, so the note does not take it.
            this.#told(now.blocks);
            return;
        }
        // The field went away under the hands of the person, who stays in the note.
        const lost = !document.activeElement || document.activeElement === document.body;
        if (before?.open && this.#focused && lost) view.focus();
        if ((update.selectionSet || update.focusChanged) && !update.docChanged) {
            this.#enter(view);
        }
        if (update.selectionSet) {
            view.dom
                .querySelector(".cm-cell-found")
                ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        }
    }

    // Says why the cell closed when text that was typed in it is in no cell any more.
    #told(blocks: readonly TableBlock[]): void {
        const { typed } = this.field;
        if (!typed || blocks.some((block) => block.rows().some((row) => row.includes(typed)))) {
            return;
        }
        this.failed("This table changed on another device, so the cell closed.");
    }

    // The note has the focus with its caret in a table: what is typed next must be in sight.
    #enter(view: EditorView): void {
        const { state } = view;
        if (!view.hasFocus || state.readOnly) return;
        const value = state.field(this.#field());
        const { anchor, head } = state.selection.main;
        const block = value.blocks.find(
            (found) => found.from !== value.text && found.holds(anchor, head),
        );
        if (!block) return;
        const { row, column } = block.cellAt(state, head);
        const range = block.read().range(row, column);
        const inside = (at: number) =>
            range ? Math.max(0, Math.min(at - range.from, range.to - range.from)) : 0;
        this.#openAt(view, block, { row, column }, [inside(anchor), inside(head)]);
    }
}
