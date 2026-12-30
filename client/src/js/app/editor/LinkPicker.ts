import { Prec, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, type ViewUpdate } from "@codemirror/view";
import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { SearchResponse } from "../../bindings";
import { NewestQuestion } from "../search/NewestQuestion";
import type { Api } from "../services/Api";
import { NewNote } from "./NewNote";
import { ParsedState } from "./ParsedState";
import type { PickerState } from "./PickerState";

// Where the `[[` starts, and what stands after it.
type Typed = { from: number; query: string };
type Answer = Pick<SearchResponse, "hits" | "found">;

/** The `[[` picker: what it offers for the text at the cursor, and what a choice writes. */
export class LinkPicker {
    static readonly #MOST = 8;

    #state: PickerState | null = null;
    #view: EditorView | null = null;
    readonly #questions = new NewestQuestion<Typed, Answer>(
        (typed) => this.#search(typed.query),
        (typed, { hits, found }) => this.#set({ ...typed, hits, found, selected: 0 }),
    );
    // Where the person closed the picker. It stays closed for that `[[`.
    #dismissed: number | null = null;

    constructor(
        private readonly api: Api,
        private readonly repoId: string,
        private readonly notePath: string,
        private readonly show: (state: PickerState | null) => void,
        // What opens the whole search, where there is one now.
        private readonly everything: () => ((query: string) => void) | undefined = () => undefined,
        private readonly failed: (message: string) => void = () => {},
        // True where the whole search takes the place of the list, as on a phone.
        private readonly atOnce: () => boolean = () => false,
    ) {}

    get state(): PickerState | null {
        return this.#state;
    }

    /** The words that the list is open for, for a choice that writes over them. */
    get words(): string | undefined {
        const state = this.#view?.state;
        if (!state) return undefined;
        const { head } = state.selection.main;
        // In a link that is written out, the words are a part of it.
        const rest = state.sliceDoc(head, state.doc.lineAt(head).to);
        return /^[^[\]]+\]\]/.test(rest) ? undefined : this.#questions.wanted?.query;
    }

    /** Whether the list ends with the row that leads to the whole search. */
    get offersEverything(): boolean {
        return !!this.everything();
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
                if (!update.docChanged && !update.selectionSet) return;
                if (this.atOnce()) this.#skip(update);
                else if (
                    update.transactions.some((made) => made.isUserEvent("select.pointer.menu"))
                )
                    this.#close();
                else this.#look(update.state);
            }),
            Prec.highest(
                keymap.of([
                    { key: "ArrowDown", run: run(() => this.#step(1)) },
                    { key: "ArrowUp", run: run(() => this.#step(-1)) },
                    { key: "Enter", run: run(() => this.accept(this.#state!.selected)) },
                    { key: "Mod-Enter", run: run(() => void this.create()) },
                    { key: "Escape", run: run(() => this.dismiss()) },
                    {
                        key: "Tab",
                        run: () => !!this.#state && this.#widen(),
                    },
                ]),
            ),
        ];
    }

    accept(index: number): void {
        const state = this.#state;
        // While the answer for newer words is on its way, no row of this list is the right one.
        if (!state || !this.#current()) return;
        const hit = state.hits[index];
        const rows = state.hits.length + (state.query.trim() ? 1 : 0);
        if (hit?.insert) this.#write(hit.insert);
        else if (index < rows) void this.create();
        else this.#widen();
    }

    /** Makes a note with the typed name beside this note, and then links to it. */
    async create(): Promise<void> {
        const view = this.#view;
        const typed = view && LinkPicker.typed(view.state);
        const name = typed?.query.trim();
        if (!view || !typed || !name) return;
        const head = view.state.selection.main.head;
        const closed = view.state.sliceDoc(head, head + 2) === "]]";
        this.#questions.drop();
        this.#set(null);
        // The list stays away while the note is made.
        this.#dismissed = typed.from;
        const asked = { api: this.api, repoId: this.repoId, notePath: this.notePath, name };
        const at = { from: typed.from, to: closed ? head + 2 : head };
        view.focus();
        await NewNote.write(view, asked, at, (message) => {
            // The list comes back with the next letter.
            this.#dismissed = null;
            this.failed(message);
        });
        // The same place can take a new `[[` later.
        if (this.#dismissed === typed.from) this.#dismissed = null;
    }

    dismiss(): void {
        this.#dismissed = this.#state?.from ?? null;
        this.#close();
    }

    // The next change brings the list back, unless the person closed it.
    #close(): void {
        this.#questions.drop();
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

    // Leads from the list to the whole search, with the words as they are now.
    #widen(): boolean {
        const everything = this.everything();
        const typed = this.#view && LinkPicker.typed(this.#view.state);
        if (!everything || !typed) return false;
        this.dismiss();
        everything(typed.query.trim());
        return true;
    }

    // No list: the whole search opens, and only for the change that typed the `[[`. So a cursor
    // that moves behind an old one, or a letter after a closed search, opens nothing.
    #skip(update: ViewUpdate): void {
        this.#close();
        if (!update.transactions.some((made) => made.isUserEvent("input.type"))) return;
        const found = LinkPicker.typed(update.state);
        if (!found) return;
        let brackets = false;
        update.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
            // A keyboard that composes can write anew what already stood there.
            if (update.startState.sliceDoc(fromA, toA).includes("[[")) return;
            if (fromB < found.from + 2 && toB > found.from && inserted.toString().includes("[")) {
                brackets = true;
            }
        });
        if (brackets) this.everything()?.(found.query.trim());
    }

    #step(by: number): void {
        const state = this.#state;
        if (!state) return;
        const rows =
            state.hits.length + (state.query.trim() ? 1 : 0) + (this.offersEverything ? 1 : 0);
        if (rows === 0) return;
        this.#set({ ...state, selected: (state.selected + by + rows) % rows });
    }

    #look(state: EditorState): void {
        const found = LinkPicker.typed(state);
        if (!found || found.from === this.#dismissed) return this.#close();
        this.#dismissed = null;
        // The list of another `[[` does not stay while this one is asked about.
        if (this.#state && this.#state.from !== found.from) this.#set(null);
        const wanted = this.#questions.wanted;
        if (wanted?.from === found.from && wanted.query === found.query) return;
        this.#questions.ask(found);
    }

    async #search(query: string): Promise<Answer> {
        const none = { hits: [], found: 0 };
        // Other words for a link, or a heading of a note: no file is named so.
        if (/[|#]/.test(query)) return none;
        try {
            return await this.api.search({
                query,
                repo_ids: [this.repoId],
                folder: null,
                kinds: ["Note", "Artifact"],
                fields: ["Title", "Folder", "Text"],
                from_path: this.notePath,
                limit: LinkPicker.#MOST,
                moving: [],
            });
        } catch {
            // The error can name the words, so only the repo is logged.
            // A log that does not take it must not end the list.
            try {
                await warn("a search for a link failed", { repo_id: this.repoId });
            } catch {
                // Nothing more can be said about it.
            }
            return none;
        }
    }

    // Whether the list is the one for what stands at the cursor now.
    #current(): boolean {
        const typed = this.#view && LinkPicker.typed(this.#view.state);
        return typed?.from === this.#state?.from && typed?.query === this.#state?.query;
    }

    /** The `[[` before the cursor and what was typed after it. */
    static typed(state: EditorState): Typed | null {
        const { head, empty } = state.selection.main;
        if (!empty) return null;
        const line = state.doc.lineAt(head);
        const match = /\[\[([^\[\]\n]*)$/.exec(state.sliceDoc(line.from, head));
        if (!match) return null;
        const tree = ParsedState.tree(state);
        if (!tree) return null;
        for (let node = tree.resolveInner(head, -1); node.parent;) {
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
