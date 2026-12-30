import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import {
    ChangeSet,
    Compartment,
    EditorSelection,
    EditorState,
    Prec,
    Text,
    Transaction,
} from "@codemirror/state";
import {
    drawSelection,
    dropCursor,
    EditorView,
    highlightActiveLine,
    highlightActiveLineGutter,
    keymap,
    lineNumbers,
    rectangularSelection,
    type Command,
    type ViewUpdate,
} from "@codemirror/view";
import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { Document } from "../../bindings";
import type { NoteEditorOptions } from "../editor/NoteEditorOptions";
import { NoteOrigin } from "../editor/NoteOrigin";
import { SaveQueue } from "../editor/SaveQueue";
import type { SaveTarget } from "../editor/SaveTarget";
import { CodeLanguage } from "./CodeLanguage";
import { CodeLook } from "./CodeLook";

// What an editor of code asks of the page around it means what it means for a note.
type Options = Pick<
    NoteEditorOptions,
    "api" | "repoId" | "parent" | "saved" | "waiting" | "restored" | "changed" | "lost"
>;

/** The editor of one code file. The document is the text of the file; only edits change it. */
export class CodeEditor {
    #view: EditorView | null = null;
    #queue: SaveQueue | null = null;
    #target: SaveTarget | null = null;
    readonly #language = new Compartment();

    constructor(private readonly options: Options) {}

    get view(): EditorView {
        if (!this.#view) throw new Error("no file is open");
        return this.#view;
    }

    get path(): string {
        return this.#queue?.path ?? "";
    }

    open(document: Document): void {
        void this.destroy();
        const { api, repoId, parent } = this.options;
        const view = new EditorView({
            parent,
            state: EditorState.create({
                doc: Text.of(document.text.split("\n")),
                extensions: [
                    EditorState.readOnly.of(document.read_only !== null),
                    EditorState.allowMultipleSelections.of(true),
                    indentUnit.of(CodeEditor.#unit(document.text)),
                    history(),
                    lineNumbers(),
                    highlightActiveLineGutter(),
                    highlightActiveLine(),
                    drawSelection(),
                    dropCursor(),
                    rectangularSelection(),
                    // No help of a keyboard: each letter of code is as typed.
                    EditorView.contentAttributes.of({
                        autocorrect: "off",
                        autocapitalize: "off",
                        spellcheck: "false",
                    }),
                    // Some languages close a tag as it is typed. This takes the letter first and
                    // writes it alone.
                    Prec.highest(
                        EditorView.inputHandler.of((view, _from, _to, _text, plain) => {
                            if (!view.state.readOnly) view.dispatch(plain());
                            return true;
                        }),
                    ),
                    // The usual Enter indents by the language, and can add a line of its own.
                    Prec.high(
                        keymap.of([
                            { key: "Enter", run: CodeEditor.#newLine, shift: CodeEditor.#newLine },
                            // The usual one removes blanks and indents by the language.
                            { key: "Mod-Enter", run: CodeEditor.#lineBelow },
                        ]),
                    ),
                    keymap.of([...searchKeymap, ...historyKeymap, ...defaultKeymap, indentWithTab]),
                    search({ top: true }),
                    highlightSelectionMatches(),
                    this.#language.of([]),
                    CodeLook.extension(),
                    EditorView.domEventHandlers({
                        blur: () => void this.flush().catch(() => {}),
                        // The editor would read a dropped file into the text.
                        drop: (event) => !!event.dataTransfer?.files.length,
                    }),
                    EditorView.updateListener.of((update) => this.#updated(update)),
                ],
            }),
        });
        this.#view = view;
        // The queue keeps this view, so that a last save still has its text after `destroy`.
        const target: SaveTarget = {
            text: () => view.state.doc,
            apply: (changes) => this.#applyFromDisk(view, changes),
            saved: (ok) => this.options.saved?.(ok),
            waiting: (waiting) => this.options.waiting?.(waiting),
            restored: () => this.options.restored?.(),
        };
        this.#target = target;
        this.#queue = new SaveQueue(api, repoId, document, target);
        void this.#color(view, document.path);
    }

    /** Saves what is not saved. It rejects when the save fails. */
    flush(): Promise<void> {
        return this.#queue?.flush() ?? Promise.resolve();
    }

    /**
     * Holds the saves while the file gets another name, then saves and reads under that name.
     * True when the file has the new name.
     */
    async follow(renamed: Promise<string | null>): Promise<boolean> {
        const queue = this.#queue;
        if (!queue) return false;
        await queue.follow(renamed);
        if ((await renamed) === null) return false;
        // A failed save was reported, and the edits stay in the queue.
        await queue.flush().catch(() => {});
        await queue.reload().catch(() => {});
        // The new name can be of another language.
        if (this.#view && this.#queue === queue) await this.#color(this.#view, queue.path);
        return true;
    }

    /** Files of the repo changed: this one may have new text. */
    async changedOnDisk(paths: string[], _source: string): Promise<void> {
        if (paths.includes(this.path)) await this.#queue?.reload();
    }

    /** Draws again what depends on the layout, after the file was out of sight. */
    measure(): void {
        this.#view?.requestMeasure();
    }

    /** Settles after the last save. Text that this save could not write goes to `lost`. */
    async destroy(): Promise<void> {
        const [view, queue, target] = [this.#view, this.#queue, this.#target];
        this.#view = null;
        this.#queue = null;
        this.#target = null;
        if (!view || !queue) return;
        view.dom.remove();
        try {
            await queue.flush();
        } catch {
            if (queue.serves(target)) this.options.lost?.(view.state.doc.toString());
        } finally {
            view.destroy();
        }
    }

    // The code of a language is loaded when a file first needs it.
    async #color(view: EditorView, path: string): Promise<void> {
        const language = CodeLanguage.of(path.slice(path.lastIndexOf("/") + 1));
        try {
            const support = language ? await language.load() : [];
            if (this.#view !== view) return;
            view.dispatch({ effects: this.#language.reconfigure(support) });
        } catch {
            await warn("could not load the colors", { repo_id: this.options.repoId });
        }
    }

    #updated(update: ViewUpdate): void {
        for (const transaction of update.transactions) {
            if (transaction.docChanged && !transaction.annotation(NoteOrigin.fromDisk)) {
                this.#queue?.record(transaction.changes);
            }
        }
        if (update.docChanged) this.options.changed?.();
    }

    #applyFromDisk(view: EditorView, changes: ChangeSet): void {
        if (changes.empty) return;
        view.dispatch({
            changes,
            annotations: [NoteOrigin.fromDisk.of(true), Transaction.addToHistory.of(false)],
        });
    }

    // Enter: the new line starts with what stands before the cursor as indent, and no more.
    static #newLine: Command = (view) => {
        const { state } = view;
        if (state.readOnly) return false;
        const changes = state.changeByRange((range) => {
            const line = state.doc.lineAt(range.from);
            const indent = /^[ \t]*/.exec(line.text.slice(0, range.from - line.from))![0];
            return {
                changes: { from: range.from, to: range.to, insert: `\n${indent}` },
                range: EditorSelection.cursor(range.from + 1 + indent.length),
            };
        });
        view.dispatch(state.update(changes, { scrollIntoView: true, userEvent: "input" }));
        return true;
    };

    // A new line under the line of the cursor, which stays as it is.
    static #lineBelow: Command = (view) => {
        const { state } = view;
        if (state.readOnly) return false;
        view.dispatch(
            state.changeByRange((range) => ({
                range: EditorSelection.cursor(state.doc.lineAt(range.head).to),
            })),
        );
        return CodeEditor.#newLine(view);
    };

    // The indent that the lines of the file use: a tab, 2 spaces or 4.
    static #unit(text: string): string {
        let tabbed = 0;
        let spaced = 0;
        // Lines of spaces whose width is no multiple of 4.
        let odd = 0;
        for (const line of text.split("\n")) {
            const indent = /^(\t| +)(?=\S)/.exec(line)?.[1];
            if (!indent) continue;
            if (indent === "\t") {
                tabbed += 1;
                continue;
            }
            // The stars of a block comment stand at an odd width, which is no indent.
            if (indent.length % 2 !== 0) continue;
            spaced += 1;
            if (indent.length % 4 !== 0) odd += 1;
        }
        if (tabbed > spaced) return "\t";
        // A few such lines are aligned text, and say nothing about the file.
        return odd > spaced / 4 ? "  " : "    ";
    }
}
