import { indentMore, undo, undoDepth } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { writable, type Readable, type Writable } from "svelte/store";

export type CodeKey =
    "tab" | "braces" | "brackets" | "square" | "quote" | "equals" | "less" | "slash" | "undo";

/** What the keys above the keyboard of a phone do in one file of code. */
export class CodeKeysState {
    // The one of the file in front, for the row above the keyboard of a phone.
    static readonly current: Writable<CodeKeysState | null> = writable(null);

    static readonly #pairs: Record<"braces" | "brackets" | "square", [string, string]> = {
        braces: ["{", "}"],
        brackets: ["(", ")"],
        square: ["[", "]"],
    };

    static readonly #signs = { quote: '"', equals: "=", less: "<", slash: "/" } as const;

    private readonly undoable: Writable<boolean>;
    public readonly canUndo: Readable<boolean>;

    constructor(private readonly view: EditorView) {
        this.undoable = writable(undoDepth(view.state) > 0);
        this.canUndo = { subscribe: this.undoable.subscribe };
    }

    /** To be called when the text changed. */
    update(): void {
        this.undoable.set(undoDepth(this.view.state) > 0);
    }

    press(key: CodeKey): void {
        const { view } = this;
        if (view.state.readOnly) return;
        if (key === "undo") undo(view);
        else if (key === "tab") this.#tab();
        else if (key === "braces" || key === "brackets" || key === "square") {
            this.#wrap(...CodeKeysState.#pairs[key]);
        } else {
            this.#write(CodeKeysState.#signs[key]);
        }
    }

    #tab(): void {
        const { state } = this.view;
        // Chosen words stay, and their lines move.
        if (state.selection.ranges.some((range) => !range.empty)) indentMore(this.view);
        else this.#write(state.facet(indentUnit));
    }

    #write(text: string): void {
        const { state } = this.view;
        this.view.dispatch(state.replaceSelection(text), {
            scrollIntoView: true,
            userEvent: "input",
        });
    }

    // Both signs stand around the words, or around the cursor when there are none.
    #wrap(open: string, close: string): void {
        const { state } = this.view;
        const changes = state.changeByRange((range) => ({
            changes: [
                { from: range.from, insert: open },
                { from: range.to, insert: close },
            ],
            range: EditorSelection.range(range.anchor + 1, range.head + 1),
        }));
        this.view.dispatch(state.update(changes, { scrollIntoView: true, userEvent: "input" }));
    }
}
