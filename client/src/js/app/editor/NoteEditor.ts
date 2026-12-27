import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
    deleteMarkupBackward,
    insertNewlineContinueMarkupCommand,
    markdown,
    markdownLanguage,
} from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import {
    Annotation,
    ChangeSet,
    Compartment,
    EditorState,
    Prec,
    Text,
    Transaction,
} from "@codemirror/state";
import {
    drawSelection,
    dropCursor,
    EditorView,
    keymap,
    rectangularSelection,
    type ViewUpdate,
} from "@codemirror/view";
import type { Document } from "../../bindings";
import { EditorLook } from "./EditorLook";
import { EditorMenu } from "./EditorMenu";
import { EmbedBlocks } from "./EmbedBlocks";
import { EmbedFrames } from "./EmbedFrames";
import { EmbedSelection } from "./EmbedSelection";
import { EmbedSelector } from "./EmbedSelector";
import { FormatKeys } from "./FormatKeys";
import { HiddenMarks } from "./HiddenMarks";
import { HeadingRename } from "./HeadingRename";
import { LinkCache } from "./LinkCache";
import { LinkOpener } from "./LinkOpener";
import { LinkFormat } from "./LinkFormat";
import { LinkPicker } from "./LinkPicker";
import { LivePreview } from "./LivePreview";
import { MediaSource } from "./MediaSource";
import { NoteDrop } from "./NoteDrop";
import type { NoteEditorOptions } from "./NoteEditorOptions";
import type { NoteHandOver } from "./NoteHandOver";
import { PasteHandler } from "./PasteHandler";
import { SaveQueue } from "./SaveQueue";
import type { SaveTarget } from "./SaveTarget";

/** The editor of one note. The document is the text of the file; only edits change it. */
export class NoteEditor {
    // Marks a change that came from the disk, which is not saved back.
    static readonly fromDisk = Annotation.define<boolean>();

    #view: EditorView | null = null;
    #queue: SaveQueue | null = null;
    #target: SaveTarget | null = null;
    #document: Document | null = null;
    #links: LinkCache | null = null;
    #frames: EmbedFrames | null = null;
    #picker: LinkPicker | null = null;
    #selector: EmbedSelector | null = null;
    #menu: EditorMenu | null = null;
    #opener: LinkOpener | null = null;
    #paste: PasteHandler | null = null;
    #drop: NoteDrop | null = null;
    #selecting = false;
    #showMarks = false;
    readonly #marks = new Compartment();

    constructor(private readonly options: NoteEditorOptions) {}

    get view(): EditorView {
        if (!this.#view) throw new Error("no note is open");
        return this.#view;
    }

    /** The menu of the open note, for a tool that is not in the menu itself. */
    get menu(): EditorMenu | null {
        return this.#menu;
    }

    /** Takes what is dropped on the page of the open note. */
    get drop(): NoteDrop | null {
        return this.#drop;
    }

    get picker(): LinkPicker | null {
        return this.#picker;
    }

    get path(): string {
        return this.#queue?.path ?? "";
    }

    /** `queue` is the one of an earlier editor that held the same text. */
    open(document: Document, queue?: SaveQueue): void {
        void this.destroy();
        const { api, repoId, host } = this.options;
        this.#document = document;
        const links = new LinkCache(api, repoId, document.path, () => this.#redraw());
        const media = new MediaSource(api, repoId, links, this.options.remote);
        const blocks: EmbedBlocks = new EmbedBlocks(media, (target) => frames.height(target));
        const frames: EmbedFrames = new EmbedFrames(
            this.options.layer,
            repoId,
            media,
            host,
            (view, target, at) => blocks.pages(view.state, target).indexOf(at),
            (view) => view === this.#view && this.#selector?.show(view),
        );
        const overlays = () => this.options.overlays;
        const opener = new LinkOpener(api, repoId, document.path, links, host, overlays, (name) =>
            this.focusHeading(name),
        );
        const menu = new EditorMenu(api, repoId, document.path, opener, overlays);
        this.#menu = menu;
        const failed = (message: string) => this.options.failed?.(message);
        const paste = new PasteHandler(this.options.importer, repoId, document.path, failed);
        this.#paste = paste;
        const picker = new LinkPicker(api, repoId, document.path, (state) =>
            this.options.picker?.(state),
        );
        this.#links = links;
        this.#frames = frames;
        this.#picker = picker;
        this.#opener = opener;

        this.#showMarks = this.options.showMarks === true;
        const selector = new EmbedSelector(blocks, frames, menu);
        this.#selector = selector;
        const readOnly = document.read_only !== null;
        const title = document.path.slice(document.path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
        const heading = new HeadingRename(
            () => title,
            (name) => this.options.heading?.(name),
        );
        const view = new EditorView({
            parent: this.options.parent,
            state: EditorState.create({
                doc: Text.of(document.text.split("\n")),
                extensions: [
                    EditorState.readOnly.of(readOnly),
                    EditorState.allowMultipleSelections.of(true),
                    history(),
                    drawSelection(),
                    dropCursor(),
                    rectangularSelection(),
                    EditorView.lineWrapping,
                    EditorView.contentAttributes.of({ spellcheck: "true" }),
                    picker.extension(),
                    selector.extension(),
                    FormatKeys.extension,
                    this.#marks.of(this.#showMarks ? [] : HiddenMarks.extension()),
                    markdown({
                        base: markdownLanguage,
                        addKeymap: false,
                        codeLanguages: languages,
                        // Text in angle brackets is a stage direction, never a block of HTML.
                        extensions: { remove: ["HTMLBlock", "HTMLTag"] },
                    }),
                    Prec.high(
                        keymap.of([
                            // Enter on an empty item ends the list at once.
                            {
                                key: "Enter",
                                run: insertNewlineContinueMarkupCommand({ nonTightLists: false }),
                            },
                            { key: "Backspace", run: deleteMarkupBackward },
                        ]),
                    ),
                    keymap.of([
                        { key: "Mod-k", run: (view) => LinkFormat.make(view) },
                        ...searchKeymap,
                        ...historyKeymap,
                        ...defaultKeymap,
                        indentWithTab,
                    ]),
                    search({ top: true }),
                    highlightSelectionMatches(),
                    EditorLook.extension(),
                    LivePreview.extension(links, media, () => this.#showMarks),
                    blocks.field(),
                    paste.extension(),
                    heading.extension(),
                    EditorView.domEventHandlers({
                        mousedown: (event, view) => opener.click(view, event),
                        contextmenu: (event, view) => menu.open(view, event),
                        paste: (event, view) => paste.paste(view, event),
                        // The page around the text takes these. The editor would read the file.
                        drop: (event) => NoteDrop.concerns(event),
                        blur: () => void this.flush().catch(() => {}),
                    }),
                    EditorView.updateListener.of((update) => this.#updated(update)),
                ],
            }),
        });
        this.#view = view;
        this.#drop = new NoteDrop(view, api, repoId, document.path, paste, failed);
        // The queue keeps this view, so that a last save still has its text after `destroy`.
        const target: SaveTarget = {
            text: () => view.state.doc,
            apply: (changes) => this.#applyFromDisk(view, changes),
            saved: (ok) => this.options.saved?.(ok),
            waiting: (waiting) => this.options.waiting?.(waiting),
            restored: () => this.options.restored?.(),
        };
        this.#target = target;
        this.#queue = queue ?? new SaveQueue(api, repoId, document, target);
        queue?.attach(target);
        frames.place(view);
    }

    /** Saves what is not saved. It rejects when the save fails. */
    flush(): Promise<void> {
        return this.#queue?.flush() ?? Promise.resolve();
    }

    /**
     * Holds the saves while the note gets another name, then saves and reads under that name.
     * True when the note has the new name.
     */
    async follow(renamed: Promise<string | null>): Promise<boolean> {
        const queue = this.#queue;
        if (!queue) return false;
        await queue.follow(renamed);
        if ((await renamed) === null) return false;
        // A failed save was reported, and the edits stay in the queue.
        await queue.flush().catch(() => {});
        // The rename can change links in this note too.
        await queue.reload().catch(() => {});
        return true;
    }

    /** For the editor that shows this note next. The queue goes along with all that waits in it. */
    handOver(focused: boolean, scrollTop: number): NoteHandOver {
        const { state } = this.view;
        const { anchor, head } = state.selection.main;
        return {
            document: { ...this.#document!, path: this.path, text: state.doc.toString() },
            queue: this.#queue!,
            anchor,
            head,
            focused,
            scrollTop,
            showMarks: this.#showMarks,
        };
    }

    /** Files of the repo changed: links may go elsewhere, and this note may have new text. */
    async changedOnDisk(paths: string[], source: string): Promise<void> {
        // The names of files decide where links go, and a save of text changes no name.
        if (source !== "Saved") {
            this.#links?.clear();
            this.#frames?.forget();
            this.#redraw();
        }
        if (paths.includes(this.path)) await this.#queue?.reload();
    }

    /** Shows or hides the signs of Markdown at the cursor. */
    setShowMarks(on: boolean): void {
        if (!this.#view || on === this.#showMarks) return;
        this.#showMarks = on;
        this.#view.dispatch({
            effects: [
                this.#marks.reconfigure(on ? [] : HiddenMarks.extension()),
                LivePreview.redraw.of(null),
            ],
        });
    }

    /** Goes where a link of this note goes. */
    async followLink(
        raw: string,
        newTab: boolean,
        event: MouseEvent,
        label: string,
    ): Promise<void> {
        await this.#opener?.followRaw(raw, newTab, event, label);
    }

    insertLink(target: string): void {
        const link = `[[${target.replace(/\.md$/i, "")}]]`;
        this.view.dispatch(this.view.state.replaceSelection(link), { userEvent: "input.link" });
        this.view.focus();
    }

    /** Puts the cursor on the heading with this name, at the top of the screen. */
    focusHeading(name: string): void {
        const wanted = name.trim().toLowerCase();
        const { doc } = this.view.state;
        for (let number = 1; number <= doc.lines; number += 1) {
            const line = doc.line(number);
            const heading = /^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line.text);
            if (heading?.[1].toLowerCase() !== wanted) continue;
            this.view.dispatch({
                selection: { anchor: line.to },
                effects: EditorView.scrollIntoView(line.from, { y: "start" }),
            });
            this.view.focus();
            return;
        }
    }

    /** Draws again what depends on the layout, after the note was out of sight. */
    measure(): void {
        if (!this.#view) return;
        this.#view.requestMeasure();
        this.#frames?.place(this.#view);
    }

    /** Settles after the last save. Text that this save could not write goes to `lost`. */
    async destroy(): Promise<void> {
        this.#selector?.destroy();
        this.#selector = null;
        this.#frames?.destroy();
        this.#paste?.close();
        this.#drop = null;
        const [view, queue, target] = [this.#view, this.#queue, this.#target];
        this.#view = null;
        this.#queue = null;
        this.#target = null;
        if (!view || !queue) return;
        view.dom.remove();
        try {
            await queue.flush();
        } catch {
            // Another editor can hold the text by now.
            if (queue.serves(target)) this.options.lost?.(view.state.doc.toString());
        } finally {
            view.destroy();
        }
    }

    #updated(update: ViewUpdate): void {
        for (const transaction of update.transactions) {
            if (transaction.docChanged && !transaction.annotation(NoteEditor.fromDisk)) {
                this.#queue?.record(transaction.changes);
            }
        }
        if (update.docChanged) this.options.changed?.();
        if (update.docChanged || update.selectionSet) this.#tellSelected(update.state);
        if (update.docChanged || update.geometryChanged || update.viewportChanged) {
            this.#frames?.place(update.view);
        }
        this.#selector?.show(update.view);
        this.options.format?.(update);
    }

    #tellSelected(state: EditorState): void {
        if (!this.options.selected) return;
        // The text of a selected picture or page is not words that a person chose.
        const ranges = EmbedSelection.at(state) ? [] : state.selection.ranges;
        const parts = ranges
            .filter((range) => !range.empty)
            .map((range) => state.sliceDoc(range.from, range.to));
        if (parts.length || this.#selecting) this.options.selected(parts);
        this.#selecting = parts.length > 0;
    }

    #applyFromDisk(view: EditorView, changes: ChangeSet): void {
        if (changes.empty) return;
        view.dispatch({
            changes,
            annotations: [NoteEditor.fromDisk.of(true), Transaction.addToHistory.of(false)],
        });
    }

    #redraw(): void {
        this.#view?.dispatch({ effects: LivePreview.redraw.of(null) });
    }
}
