import type { Box } from "./Box";
import { TableCellMark } from "./TableCellMark";
import type { InlineKind } from "./InlineKind";
import type { CellPosition } from "./TableBlock";
import { TableText } from "./TableText";
import { TextDiff } from "./TextDiff";

/** The cell that is open. */
export interface OpenCell extends CellPosition {
    // Where the block of its table starts.
    at: number;
    // Where the caret goes when the cell opens, or null for the end of the text.
    select: [anchor: number, head: number] | null;
    // Another number for each cell that is opened.
    serial: number;
    // Raised when the field has to take the text of the note again.
    reset: number;
    // Raised by a change from outside, which text that was typed here holds out against.
    outside: number;
}

export type CellDirection = "left" | "right" | "up" | "down";

/** What the field asks of the table around it. */
export interface TableCellActions {
    write(value: string, userEvent: string): void;
    tab(back: boolean): void;
    enter(back: boolean): void;
    escape(): void;
    arrow(direction: CellDirection): void;
    undo(): void;
    redo(): void;
    search(): void;
    refuse(): void;
    left(): void;
}

/**
 * The text field of the open cell. There is one for an editor, and it moves from cell to cell. A
 * copy of its text under it gives the cell the size that the same text has in a closed cell.
 */
export class TableCellField {
    private static readonly MARKS: Record<string, InlineKind> = {
        b: "bold",
        i: "italic",
        e: "code",
    };

    static readonly #fields = new WeakMap<Element, TableCellField>();

    readonly element = document.createElement("div");
    readonly input = document.createElement("textarea");
    readonly #sizer = document.createElement("div");
    #shown: OpenCell | null = null;
    // The text of the cell in the note.
    #noted = "";
    // True when the person typed here and the field still holds that.
    #typed = false;
    #composing = false;
    // Set when the note got another text while the person composed: what the field held then, and
    // the text of the note that it was made from.
    #waiting: { held: string; base: string } | null = null;

    constructor(private readonly actions: TableCellActions) {
        this.element.className = "cm-cell-edit";
        this.#sizer.className = "cm-cell-sizer";
        this.#sizer.setAttribute("aria-hidden", "true");
        this.input.rows = 1;
        // The same help from a keyboard as in the text of the note.
        this.input.setAttribute("autocorrect", "on");
        this.input.setAttribute("autocapitalize", "sentences");
        this.input.setAttribute("spellcheck", "true");
        this.input.setAttribute("aria-label", "Table cell");
        this.element.append(this.#sizer, this.input);

        const input = this.input;
        TableCellField.#fields.set(input, this);
        input.addEventListener("keydown", (event) => this.#key(event));
        input.addEventListener("beforeinput", (event) => this.#before(event as InputEvent));
        input.addEventListener("input", () => {
            this.#commit(this.#composing ? "input.type.compose" : "input.type");
        });
        input.addEventListener("compositionstart", () => (this.#composing = true));
        input.addEventListener("compositionend", () => this.#composed());
        input.addEventListener("paste", (event) => this.#paste(event));
        input.addEventListener("drop", (event) => this.#drop(event));
        input.addEventListener("blur", () => this.actions.left());
    }

    /** The field that `element` is the text of, or null. */
    static of(element: Element | null): TableCellField | null {
        return (element && TableCellField.#fields.get(element)) ?? null;
    }

    /** Puts a format on the chosen text of the cell, or takes it away. */
    mark(kind: InlineKind): void {
        TableCellMark.toggle(this.input, kind);
        this.#commit("input.format");
    }

    /** True when the chosen text of the cell has the format. */
    has(kind: InlineKind): boolean {
        return TableCellMark.active(this.input, kind);
    }

    /** True while words are chosen in the cell. */
    get chosen(): boolean {
        const { value, selectionStart, selectionEnd } = this.input;
        return /\S/.test(value.slice(selectionStart, selectionEnd));
    }

    /** Where the chosen words are on the screen. The copy under the field has the same lines. */
    get place(): Box {
        const text = this.#sizer.firstChild!;
        const range = document.createRange();
        range.setStart(text, this.input.selectionStart);
        range.setEnd(text, this.input.selectionEnd);
        return range.getBoundingClientRect();
    }

    /** What the person typed here, or nothing when the field holds only what the note gave it. */
    get typed(): string {
        return this.#typed ? TableText.shown(this.input.value) : "";
    }

    /** Takes the text of the note where the field has none of its own to keep. */
    show(cell: OpenCell, text: string): void {
        const before = this.#shown;
        const noted = this.#noted;
        this.#shown = cell;
        this.#noted = text;
        if (before?.serial !== cell.serial) {
            this.#composing = false;
            this.#waiting = null;
            this.#take(text);
            const [anchor, head] = cell.select ?? [text.length, text.length];
            const direction = head < anchor ? "backward" : "forward";
            this.input.setSelectionRange(Math.min(anchor, head), Math.max(anchor, head), direction);
        } else if (this.#composing) {
            // A field that is written to would lose the letters that are being composed, so the
            // new text waits for the end of the word.
            const held = this.input.value;
            if (noted !== text && TableText.shown(held) === noted) {
                this.#waiting ??= { held, base: this.#spelled(noted) };
            }
        } else if (before.reset !== cell.reset) {
            if (this.input.value !== text) this.#take(text);
        } else if (before.outside !== cell.outside && noted !== text) {
            // The note holds all that was typed here, so nothing is lost with the new text.
            if (TableText.shown(this.input.value) === noted) {
                this.#replace(this.#spelled(noted), text);
            }
        }
    }

    /** Ends a composition, so that all that was typed is in the note. */
    settle(): void {
        if (!this.#composing) return;
        // The browser hands over what it composes when the field loses the focus.
        this.input.blur();
        this.#composed();
        this.#commit("input.type");
    }

    focus(): void {
        if (document.activeElement !== this.input) this.input.focus();
    }

    // The text of the field where it spells `noted` in another way, such as with the backslash of
    // a bar, so that places in it can be followed.
    #spelled(noted: string): string {
        return this.input.value.trim() === noted ? noted : this.input.value;
    }

    // The note has the newer text, so a field that did not change since takes it.
    #composed(): void {
        const waiting = this.#waiting;
        this.#composing = false;
        this.#waiting = null;
        if (waiting?.held === this.input.value) this.#replace(waiting.base, this.#noted);
    }

    // Takes another text and keeps the caret beside the same letters.
    #replace(old: string, text: string): void {
        const { selectionStart, selectionEnd, selectionDirection } = this.input;
        const changes = TextDiff.changes(old, text);
        const map = (at: number) => changes.mapPos(Math.min(at, old.length), 1);
        const [start, end] = [map(selectionStart), map(selectionEnd)];
        this.#take(text);
        this.input.setSelectionRange(start, end, selectionDirection);
    }

    #take(text: string): void {
        this.#typed = false;
        this.input.value = text;
        this.input.setSelectionRange(text.length, text.length);
        this.#size();
    }

    // The mark after the last line keeps an empty one as high as a line.
    #size(): void {
        this.#sizer.textContent = `${this.input.value}\u200b`;
    }

    #commit(userEvent: string): void {
        // A keyboard can send the composed word once more, which must not undo the newer text.
        if (this.#waiting?.held === this.input.value) return;
        this.#waiting = null;
        this.#typed = true;
        const { value } = this.input;
        if (!this.#composing && /[\r\n]/.test(value)) {
            this.input.value = value.replace(/[\r\n]+/g, " ");
        }
        this.#size();
        this.actions.write(this.input.value, userEvent);
    }

    #key(event: KeyboardEvent): void {
        // A keyboard that composes uses these keys for itself.
        if (event.isComposing || event.keyCode === 229) return;
        const run = event.ctrlKey || event.metaKey ? this.#command(event) : this.#plain(event);
        if (!run) return;
        event.preventDefault();
        event.stopPropagation();
        run();
    }

    #command({ key, shiftKey, altKey }: KeyboardEvent): (() => void) | null {
        if (altKey) return null;
        const name = key.toLowerCase();
        if (name === "z") return () => (shiftKey ? this.actions.redo() : this.actions.undo());
        if (name === "y") return () => this.actions.redo();
        if (name === "f") return () => this.actions.search();
        const kind = shiftKey ? (name === "x" ? "strike" : undefined) : TableCellField.MARKS[name];
        if (!kind) return null;
        return () => this.mark(kind);
    }

    #plain({ key, shiftKey, altKey }: KeyboardEvent): (() => void) | null {
        if (altKey) return null;
        if (key === "Tab") return () => this.actions.tab(shiftKey);
        if (key === "Enter") return () => this.actions.enter(shiftKey);
        if (key === "Escape") return () => this.actions.escape();
        const { selectionStart, selectionEnd, value } = this.input;
        if (shiftKey || selectionStart !== selectionEnd) return null;
        const first = selectionStart === 0;
        const last = selectionStart === value.length;
        if (key === "ArrowLeft" && first) return () => this.actions.arrow("left");
        if (key === "ArrowRight" && last) return () => this.actions.arrow("right");
        if (key === "ArrowUp" && (first || this.#oneRow())) return () => this.actions.arrow("up");
        if (key === "ArrowDown" && (last || this.#oneRow())) {
            return () => this.actions.arrow("down");
        }
        return null;
    }

    // Without a layout there is only one row.
    #oneRow(): boolean {
        const line = parseFloat(getComputedStyle(this.input).lineHeight);
        return !(this.input.scrollHeight > line * 1.5);
    }

    // What a keyboard of a phone sends without a key.
    #before(event: InputEvent): void {
        const run = {
            historyUndo: () => this.actions.undo(),
            historyRedo: () => this.actions.redo(),
            insertLineBreak: () => this.actions.enter(false),
            insertParagraph: () => this.actions.enter(false),
        }[event.inputType];
        if (!run) return;
        event.preventDefault();
        run();
    }

    #paste(event: ClipboardEvent): void {
        event.preventDefault();
        event.stopPropagation();
        const data = event.clipboardData;
        if (!data) return;
        if (data.files.length > 0) return this.actions.refuse();
        const html = data.getData("text/html");
        const text =
            data.getData("text/plain") ||
            (html
                ? (new DOMParser().parseFromString(html, "text/html").body.textContent ?? "")
                : "");
        if (!text) return;
        const { selectionStart, selectionEnd } = this.input;
        const line = text.replace(/[\r\n]+/g, " ");
        this.input.setRangeText(line, selectionStart, selectionEnd, "end");
        this.#commit("input.paste");
    }

    #drop(event: DragEvent): void {
        if (!event.dataTransfer?.types.includes("Files")) return;
        event.preventDefault();
        event.stopPropagation();
        this.actions.refuse();
    }
}
