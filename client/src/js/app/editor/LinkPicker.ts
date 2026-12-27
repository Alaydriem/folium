import { Prec, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import type { LinkChoice } from "../../bindings";
import type { Api } from "../services/Api";
import type { PickerState } from "./PickerState";

/** The `[[` picker: what it offers for the text at the cursor, and what a choice writes. */
export class LinkPicker {
    #state: PickerState | null = null;
    #view: EditorView | null = null;
    // Counts the requests, so that a late answer is dropped.
    #latest = 0;
    // Where the person closed the picker. It stays closed for that `[[`.
    #dismissed: number | null = null;

    constructor(
        private readonly api: Api,
        private readonly repoId: string,
        private readonly notePath: string,
        private readonly show: (state: PickerState | null) => void,
    ) {}

    get state(): PickerState | null {
        return this.#state;
    }

    extension(): Extension {
        const run = (action: () => void) => () => {
            if (!this.#state) return false;
            action();
            return true;
        };
        return [
            EditorView.updateListener.of((update) => {
                this.#view = update.view;
                if (update.docChanged || update.selectionSet) void this.#look(update.state);
            }),
            Prec.highest(
                keymap.of([
                    { key: "ArrowDown", run: run(() => this.#step(1)) },
                    { key: "ArrowUp", run: run(() => this.#step(-1)) },
                    { key: "Enter", run: run(() => this.accept(this.#state!.selected)) },
                    { key: "Mod-Enter", run: run(() => void this.create()) },
                    { key: "Escape", run: run(() => this.dismiss()) },
                ]),
            ),
        ];
    }

    accept(index: number): void {
        const choice = this.#state?.choices[index];
        if (!choice) void this.create();
        else this.#write(choice.insert);
    }

    /** Makes a note with the typed name beside this note, and links to it. */
    async create(): Promise<void> {
        const name = this.#state?.query.trim();
        if (!name) return;
        const slash = this.notePath.lastIndexOf("/");
        const folder = slash < 0 ? null : this.notePath.slice(0, slash);
        this.#write(`[[${name}]]`);
        await this.api.createNote(this.repoId, folder, name);
    }

    dismiss(): void {
        this.#dismissed = this.#state?.from ?? null;
        this.#set(null);
    }

    #write(link: string): void {
        const view = this.#view;
        if (!view || !this.#state) return;
        const { from } = this.#state;
        const head = view.state.selection.main.head;
        const closed = view.state.sliceDoc(head, head + 2) === "]]";
        this.#set(null);
        view.dispatch({
            changes: { from, to: closed ? head + 2 : head, insert: link },
            selection: { anchor: from + link.length },
            userEvent: "input.complete",
        });
        view.focus();
    }

    #step(by: number): void {
        const state = this.#state;
        if (!state) return;
        const rows = state.choices.length + (state.query.trim() ? 1 : 0);
        if (rows === 0) return;
        this.#set({ ...state, selected: (state.selected + by + rows) % rows });
    }

    async #look(state: EditorState): Promise<void> {
        const request = ++this.#latest;
        const found = LinkPicker.#typed(state);
        if (!found || found.from === this.#dismissed) return this.#set(null);
        this.#dismissed = null;
        const choices = await this.api.linkChoices(this.repoId, found.query, this.notePath);
        if (request !== this.#latest) return;
        this.#set({ ...found, choices: LinkPicker.#grouped(choices), selected: 0 });
    }

    // Notes together and the other files together. The group of the best choice comes first.
    static #grouped(choices: LinkChoice[]): LinkChoice[] {
        const note = (choice?: LinkChoice) => /\.md$/i.test(choice?.path ?? "");
        const first = note(choices[0]);
        return choices.toSorted((a, b) => Number(note(a) !== first) - Number(note(b) !== first));
    }

    static #typed(state: EditorState): { from: number; query: string } | null {
        const { head, empty } = state.selection.main;
        if (!empty) return null;
        const line = state.doc.lineAt(head);
        const match = /\[\[([^\[\]\n]*)$/.exec(state.sliceDoc(line.from, head));
        if (!match) return null;
        for (let node = syntaxTree(state).resolveInner(head, -1); node.parent;) {
            if (node.name.includes("Code")) return null;
            node = node.parent;
        }
        return { from: line.from + match.index, query: match[1] };
    }

    #set(state: PickerState | null): void {
        if (state === null && this.#state === null) return;
        this.#state = state;
        this.show(state);
    }
}
