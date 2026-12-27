import { Transaction, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { NoteHeading } from "./NoteHeading";

/**
 * Watches a first heading that says the name of the file. When the person gives it other words
 * and leaves it, `ask` gets them, once for each new heading.
 */
export class HeadingRename {
    // What a file name cannot hold on one of the systems.
    private static readonly REFUSED = /[\\/:*?"<>|\u0000-\u001f]|^\.|\.$/;

    #changed = false;
    readonly #asked = new Set<string>();

    constructor(
        private readonly title: () => string,
        private readonly ask: (name: string) => void,
    ) {}

    extension(): Extension {
        return EditorView.updateListener.of((update) => this.#updated(update));
    }

    #updated(update: ViewUpdate): void {
        const before = HeadingRename.#first(update.startState);
        const now = HeadingRename.#first(update.state);
        if (before !== now) {
            const outside = update.transactions.some(
                (one) => one.docChanged && one.annotation(Transaction.addToHistory) === false,
            );
            if (outside) this.#changed = false;
            else if (NoteHeading.repeats(before, this.title())) this.#changed = true;
        }
        if (!this.#changed) return;
        const { head } = update.state.selection.main;
        const left = update.focusChanged && !update.view.hasFocus && document.hasFocus();
        if (head <= update.state.doc.line(1).to && !left) return;
        const name = NoteHeading.name(now);
        if (!name || this.#asked.has(name) || HeadingRename.REFUSED.test(name)) return;
        if (NoteHeading.repeats(now, this.title())) return;
        this.#asked.add(name);
        this.ask(name);
    }

    static #first(state: EditorState): string {
        return state.doc.line(1).text;
    }
}
