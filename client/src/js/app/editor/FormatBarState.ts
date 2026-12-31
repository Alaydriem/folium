import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { writable, type Readable, type Writable } from "svelte/store";
import type { ChosenCell } from "./ChosenCell";
import { CodeBlock } from "./CodeBlock";
import type { EditorMenu } from "./EditorMenu";
import { EmbedSelection } from "./EmbedSelection";
import type { FormatBarView } from "./FormatBarView";
import { FormatTools } from "./FormatTools";
import { TableCellField } from "./TableCellField";

/** Decides when the format tools of one editor show. */
export class FormatBarState {
    // The one of the note in front, for the bar above the keyboard of a phone.
    static readonly current: Writable<FormatBarState | null> = writable(null);

    // Up to this many characters, the tools are worked out faster than a person can see.
    static readonly LARGE = 50_000;
    static readonly REST = 300;

    private readonly store: Writable<FormatBarView>;
    public readonly view: Readable<FormatBarView>;

    #now: FormatBarView;
    #focused: boolean;
    #pressed = false;
    #blocked = false;
    #dismissed = false;
    #touch = false;
    #bar: HTMLElement | null = null;
    // The very large selection that has to rest first.
    #waiting: EditorState | null = null;
    #timer: ReturnType<typeof setTimeout> | undefined;
    readonly #off: (() => void)[] = [];

    constructor(
        readonly editor: EditorView,
        readonly menu: EditorMenu,
    ) {
        this.#focused = editor.hasFocus;
        this.#now = {
            state: editor.state,
            shown: false,
            code: false,
            touch: false,
            cell: null,
        };
        this.store = writable(this.#now);
        this.view = { subscribe: this.store.subscribe };
        this.#listen(editor.dom, "focusin", () => this.#focus(true));
        this.#listen(editor.dom, "focusout", (event) => this.#left(event as FocusEvent));
        this.#listen(editor.dom, "keydown", (event) => this.#key(event as KeyboardEvent), true);
        this.#listen(editor.dom, "pointerdown", (event) => {
            this.#touch = (event as PointerEvent).pointerType === "touch";
            // The bar waits until the mouse button is up. A finger has its own handles.
            this.#pressed = !this.#touch;
            this.#tell();
        });
        // The editor tells nothing of the words that are chosen in the field of a cell.
        this.#listen(document, "selectionchange", () => {
            if (!editor.dom.contains(TableCellField.of(document.activeElement)?.input ?? null)) {
                return;
            }
            this.#dismissed = false;
            this.#tell();
        });
        // Words that the mouse moves end the press with a drop, and not with the button.
        for (const name of ["pointerup", "dragend", "drop"]) {
            const up = () => {
                if (!this.#pressed) return;
                this.#pressed = false;
                this.#tell();
            };
            this.#listen(window, name, up, true);
        }
    }

    update({ selectionSet }: { selectionSet: boolean }): void {
        // A change from the disk moves the selection but does not choose other words.
        if (selectionSet) this.#dismissed = false;
        this.#tell();
    }

    /** True while a menu, a question or the picker of links is open. */
    block(on: boolean): void {
        this.#blocked = on;
        this.#tell();
    }

    /** The bar, which can hold the focus in the place of the text. */
    bar(element: HTMLElement): () => void {
        this.#bar = element;
        const left = (event: FocusEvent) => this.#left(event);
        element.addEventListener("focusout", left);
        return () => {
            element.removeEventListener("focusout", left);
            this.#bar = null;
        };
    }

    destroy(): void {
        for (const off of this.#off) off();
        this.#focus(false);
        this.#stop();
    }

    #focus(on: boolean): void {
        this.#focused = on;
        this.#tell();
    }

    #left({ relatedTarget }: FocusEvent): void {
        const to = relatedTarget as Node | null;
        if (to && (this.editor.dom.contains(to) || this.#bar?.contains(to))) return;
        this.#focus(false);
    }

    #key(event: KeyboardEvent): void {
        if (event.key.startsWith("Arrow")) this.#touch = false;
        // The keys are those of a bar that can be seen.
        if (!this.#now.shown || this.#now.code) return;
        if (event.key === "Escape") {
            this.#dismissed = true;
            this.#tell();
        } else if (event.key === "F10" && event.altKey) {
            this.#bar?.querySelector<HTMLElement>("button")?.focus();
        } else {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
    }

    #tell(rested = false): void {
        const { state } = this.editor;
        const free = this.#focused && !this.#pressed && !this.#blocked && !this.#dismissed;
        const cell = free ? this.#cell() : null;
        const shown = free && (cell !== null || FormatBarState.#chosen(state));
        if (shown && !rested && FormatBarState.#large(state) && state !== this.#now.state) {
            this.#wait(state);
            return;
        }
        this.#stop();
        // Nothing is told while a person only types.
        if (!shown && !this.#now.shown) return;
        const code = shown && FormatBarState.#inCode(state);
        this.#now = { state, shown, code, touch: this.#touch, cell };
        this.store.set(this.#now);
    }

    // The cell with chosen words, also while a button of the bar holds the focus in its place.
    #cell(): ChosenCell | null {
        const at = document.activeElement;
        const field = this.#bar?.contains(at) ? this.#now.cell?.field : TableCellField.of(at);
        if (!field?.chosen || !this.editor.dom.contains(field.input)) return null;
        return { field, on: FormatTools.INLINE.filter((kind) => field.has(kind)) };
    }

    // Until it rests, the bar stays as it is. A scroll or a redraw does not start the time again.
    #wait(state: EditorState): void {
        const same =
            this.#waiting?.doc === state.doc && this.#waiting.selection.eq(state.selection);
        if (same) return;
        this.#stop();
        this.#waiting = state;
        this.#timer = setTimeout(() => this.#tell(true), FormatBarState.REST);
    }

    #stop(): void {
        clearTimeout(this.#timer);
        this.#waiting = null;
    }

    static #large({ selection: { main } }: EditorState): boolean {
        return main.to - main.from > FormatBarState.LARGE;
    }

    static #chosen(state: EditorState): boolean {
        const { main, ranges } = state.selection;
        if (main.empty || ranges.length > 1 || state.readOnly) return false;
        if (EmbedSelection.at(state)) return false;
        return /\S/.test(state.sliceDoc(main.from, main.to));
    }

    static #inCode(state: EditorState): boolean {
        const { from, to } = state.selection.main;
        // Found from the end: a selection from a line start begins before an indented fence.
        const block = CodeBlock.at(state, to);
        return block !== null && from >= state.doc.lineAt(block.from).from && to <= block.to;
    }

    #listen(on: EventTarget, name: string, run: (event: Event) => void, capture = false): void {
        on.addEventListener(name, run, capture);
        this.#off.push(() => on.removeEventListener(name, run, capture));
    }
}
