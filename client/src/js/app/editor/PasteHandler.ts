import { Facet, Prec, type EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { AddedLink } from "../files/AddedLink";
import type { FileImporter } from "../files/FileImporter";
import { OutsideFile } from "../outside/OutsideFile";
import { FilePicker } from "../files/FilePicker";
import type { DropPlace } from "./DropPlace";
import { EmbedBlocks } from "./EmbedBlocks";
import { EmbedPlace } from "./EmbedPlace";
import { FoliumPaste } from "./FoliumPaste";
import { HtmlToMarkdown } from "./HtmlToMarkdown";
import { WaitingPlace } from "./WaitingPlace";

/** Puts files, images and rich text in the text of a note. */
export class PasteHandler {
    static readonly #handler = Facet.define<PasteHandler>();
    // What the Markdown language takes for an address.
    private static readonly ADDRESS = /^(https?:\/\/|mailto:|xmpp:|www\.)/;
    // A file would put a new folder beside the note, in a folder of someone else.
    private static readonly NO_FILES = "Pictures can be added only in a notebook.";

    readonly #waiting = new Set<WaitingPlace>();
    #inserting = false;
    #closed = false;

    constructor(
        private readonly importer: FileImporter,
        private readonly repoId: string,
        private readonly notePath: string,
        private readonly failed: (message: string) => void,
    ) {}

    /** The one of the editor with this state. */
    static of(state: EditorState): PasteHandler | null {
        return state.facet(PasteHandler.#handler)[0] ?? null;
    }

    /** Keeps the places of files that are not saved yet. The editor must have it. */
    extension(): Extension {
        const follow = EditorView.updateListener.of((update) => {
            const side = this.#inserting ? 1 : -1;
            for (const waiting of this.#waiting) waiting.follow(update, side);
        });
        return [PasteHandler.#handler.of(this), follow];
    }

    /**
     * In a block of code an address goes in as it is. The language would make a link of the chosen
     * words, which is only more text there.
     */
    static readonly inCode = Prec.high(
        EditorView.domEventHandlers({
            paste: (event, view) => {
                const { main } = view.state.selection;
                const text = event.clipboardData?.getData("text/plain") ?? "";
                if (main.empty || view.state.readOnly || !PasteHandler.ADDRESS.test(text)) {
                    return false;
                }
                if (!EmbedBlocks.inCode(view.state, main.from)) return false;
                event.preventDefault();
                PasteHandler.#type(view, text);
                return true;
            },
        }),
    );

    paste(view: EditorView, event: ClipboardEvent): boolean {
        const data = event.clipboardData;
        if (!data || view.state.readOnly) return false;
        const files = Array.from(data.files);
        // Where no file is taken, the text that came with one is what gets pasted.
        const html = data.getData("text/html");
        const beside =
            OutsideFile.is(this.repoId) &&
            !!(data.getData("text/plain") || (html && HtmlToMarkdown.convert(html)));
        if (files.length > 0 && !beside) {
            event.preventDefault();
            void this.attach(view, files, view.state.selection.main);
            return true;
        }
        if (FoliumPaste.into(view, data.getData("text/plain"))) {
            event.preventDefault();
            return true;
        }
        const markdown = html ? HtmlToMarkdown.convert(html) : null;
        if (markdown === null) return false;
        event.preventDefault();
        PasteHandler.#type(view, markdown);
        return true;
    }

    /** Does what the keyboard does, for a menu. Files that were copied in the system are not seen. */
    async fromClipboard(view: EditorView): Promise<void> {
        if (view.state.readOnly) return;
        const { doc, selection } = view.state;
        const waiting = new WaitingPlace(selection.main);
        this.#waiting.add(waiting);
        const found = await PasteHandler.#clipboard(!OutsideFile.is(this.repoId));
        this.#waiting.delete(waiting);
        if (found instanceof File) {
            await this.attach(view, [found], waiting.place);
        } else if (!found) {
            this.failed("Use Ctrl+V to paste files.");
        } else if (!this.#closed) {
            const same = view.state.doc.eq(doc) && view.state.selection.eq(selection);
            if (same) FoliumPaste.into(view, found) || PasteHandler.#type(view, found);
            else PasteHandler.#typeAt(view, found, waiting);
        }
    }

    /** Asks for files and puts them where the cursor is now. Chosen words stay, before the link. */
    async choose(view: EditorView, at?: "end"): Promise<void> {
        if (view.state.readOnly || OutsideFile.is(this.repoId)) return;
        const { from, to } = view.state.selection.main;
        // A line that was chosen with its end reaches to the start of the next line.
        const wholeLine = to > from && view.state.doc.lineAt(to).from === to;
        const place: DropPlace = at ?? { from, to: wholeLine ? to - 1 : to, after: true };
        await this.attach(view, FilePicker.pick(), place);
        // The picker took the focus, and with it the keyboard of a phone. A person who went to
        // another field while a large file was saved stays there.
        const now = document.activeElement;
        const free = !now || now === document.body || view.dom.contains(now);
        if (!this.#closed && free) view.focus();
    }

    /** Saves the files, then writes their links where the place is by then. */
    async attach(
        view: EditorView,
        files: File[] | Promise<File[]>,
        place: DropPlace,
    ): Promise<void> {
        if (OutsideFile.is(this.repoId)) return this.failed(PasteHandler.NO_FILES);
        const links = await this.insertWhen(view, this.#save(files), place);
        if (links.length === 0 || !this.#closed) return;
        const added = links.length === 1 ? "The file was" : "The files were";
        this.failed(`${added} added, but the note was closed. No link was written.`);
    }

    /** Writes the links when they are known. A closed note gets none. */
    async insertWhen(
        view: EditorView,
        ready: Promise<AddedLink[]>,
        place: DropPlace,
    ): Promise<AddedLink[]> {
        const waiting = new WaitingPlace(place);
        this.#waiting.add(waiting);
        let links: AddedLink[];
        try {
            links = await ready;
        } finally {
            this.#waiting.delete(waiting);
        }
        if (links.length > 0 && !this.#closed) {
            this.#write(view, links, waiting.place, !waiting.moved);
        }
        return links;
    }

    // Follows a place through the changes of the note, until it is released.
    keep(place: DropPlace): WaitingPlace {
        const waiting = new WaitingPlace(place);
        this.#waiting.add(waiting);
        return waiting;
    }

    release(waiting: WaitingPlace): void {
        this.#waiting.delete(waiting);
    }

    get closed(): boolean {
        return this.#closed;
    }

    /** The note goes away. A file that is still being saved gets no link. */
    close(): void {
        this.#closed = true;
    }

    async #save(files: File[] | Promise<File[]>): Promise<AddedLink[]> {
        const chosen = await files;
        if (chosen.length === 0) return [];
        if (!this.#closed) return this.importer.toNote(this.repoId, this.notePath, chosen);
        this.failed("The note was closed. No file was added.");
        return [];
    }

    // A picture, or text as Markdown. `null` when there is nothing that a page can read. Without
    // `pictures`, a picture is taken only where no text came with it.
    static async #clipboard(pictures: boolean): Promise<File | string | null> {
        try {
            const items = await navigator.clipboard.read();
            const picture = async () => {
                for (const item of items) {
                    const type = item.types.find((one) => one.startsWith("image/"));
                    if (!type) continue;
                    const ending = type.slice("image/".length).replace(/\+.*$/, "");
                    return new File([await item.getType(type)], `image.${ending}`, { type });
                }
                return null;
            };
            const first = pictures ? await picture() : null;
            if (first) return first;
            const read = async (type: string) => {
                const item = items.find((one) => one.types.includes(type));
                return item ? await (await item.getType(type)).text() : "";
            };
            const html = await read("text/html");
            const markdown = html ? HtmlToMarkdown.convert(html) : null;
            const text = markdown ?? ((await read("text/plain")) || null);
            return text ?? (await picture());
        } catch {
            // Refused, or not known here. Plain text has a way of its own.
            return (await navigator.clipboard.readText().catch(() => "")) || null;
        }
    }

    // Goes to every cursor, as each paste of the editor does.
    static #type(view: EditorView, text: string): void {
        view.dispatch(view.state.replaceSelection(text), {
            userEvent: "input.paste",
            scrollIntoView: true,
        });
    }

    // The note or the cursor changed in the meantime, so the text goes to the place that was kept.
    static #typeAt(view: EditorView, text: string, { place, moved }: WaitingPlace): void {
        if (typeof place === "string") return;
        const { from, to } = place;
        const changes = view.state.changes({ from, to, insert: text });
        view.dispatch({
            changes,
            selection: moved ? undefined : { anchor: changes.mapPos(to, 1) },
            userEvent: "input.paste",
            scrollIntoView: !moved,
        });
    }

    #write(view: EditorView, links: AddedLink[], place: DropPlace, select: boolean): void {
        const spec = EmbedPlace.changes(view.state, place, links);
        if (!spec) {
            this.failed("No link was written.");
            return;
        }
        const { selection, ...change } = spec;
        this.#inserting = true;
        try {
            view.dispatch(select ? { ...change, selection, scrollIntoView: true } : change);
        } finally {
            this.#inserting = false;
        }
    }
}
