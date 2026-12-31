import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { EditorView } from "@codemirror/view";
import { DroppedFiles } from "../files/DroppedFiles";
import { TreeDrag } from "../files/TreeDrag";
import { OutsideFile } from "../outside/OutsideFile";
import type { Api } from "../services/Api";
import type { DropHint } from "./DropHint";
import type { DropPlace } from "./DropPlace";
import { EmbedLine } from "./EmbedLine";
import { EmbedPlace } from "./EmbedPlace";
import type { PasteHandler } from "./PasteHandler";

/** Files and rows of the file list that are dropped anywhere on the page of a note. */
export class NoteDrop {
    // A page can read the type of a dragged file before the drop, but not its name.
    private static readonly DRAWN = /^(image\/(png|jpeg|gif|webp|svg\+xml)|text\/html)$/;

    constructor(
        private readonly view: EditorView,
        private readonly api: Api,
        private readonly repoId: string,
        private readonly notePath: string,
        private readonly paste: PasteHandler,
        private readonly failed: (message: string) => void,
    ) {}

    /** False for a drag that is not about files, such as chosen text: the editor moves that. */
    static concerns(event: DragEvent): boolean {
        return DroppedFiles.has(event.dataTransfer) || NoteDrop.#row(event) !== null;
    }

    takes(event: DragEvent): boolean {
        if (this.view.state.readOnly) return false;
        if (DroppedFiles.has(event.dataTransfer)) return true;
        const row = NoteDrop.#row(event);
        return row !== null && row.repoId === this.repoId && row.kind !== "Folder";
    }

    place(event: DragEvent): DropPlace {
        const box = this.view.contentDOM.getBoundingClientRect();
        if (event.clientY < box.top) return "start";
        if (event.clientY > box.bottom) return "end";
        const at = this.view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
        const beside = event.clientX < box.left || event.clientX > box.right;
        if (!beside) return { from: at, to: at };
        const { to } = this.view.state.doc.lineAt(at);
        return { from: to, to, ownLine: true };
    }

    hint(event: DragEvent): DropHint {
        const { view } = this;
        const place = this.place(event);
        // The editor shows no cursor over a picture or a page.
        const inLine = (event.target as Element).closest(".cm-line") !== null;
        const exact =
            inLine &&
            typeof place !== "string" &&
            !place.ownLine &&
            !this.#embeds(event) &&
            !EmbedPlace.isEmbed(view.state, place.from);
        if (exact) return { line: null };
        const above = EmbedPlace.above(view.state, place);
        const y = above === null ? 0 : view.lineBlockAt(above).bottom;
        return { line: view.documentTop + y };
    }

    /** Takes the cursor of the drag away. The editor does not see a drag that ends over a picture. */
    clear(): void {
        const relatedTarget = document.body;
        this.view.contentDOM.dispatchEvent(new MouseEvent("dragleave", { relatedTarget }));
    }

    /** Ends when the links are in the text. */
    async drop(event: DragEvent): Promise<void> {
        event.preventDefault();
        const place = this.place(event);
        const data = event.dataTransfer;
        if (data && DroppedFiles.has(data)) {
            // A file in no notebook has no file list, and the paste says why it takes nothing.
            if (DroppedFiles.hasFolder(data) && !OutsideFile.is(this.repoId)) {
                this.failed("Drop a folder on the file list.");
                return;
            }
            const files = Array.from(data.files);
            this.view.focus();
            await this.paste.attach(this.view, files, place);
            return;
        }
        const row = NoteDrop.#row(event);
        if (!row) return;
        this.view.focus();
        try {
            await this.paste.insertWhen(this.view, this.#link(row.path), place);
        } catch {
            this.failed("No link was written.");
            await warn("a link to a dropped row was not made", { repo_id: this.repoId });
        }
    }

    async #link(path: string) {
        const insert = await this.api.linkTo(this.repoId, this.notePath, path);
        return [{ path, insert, embeds: EmbedLine.parse(insert) !== null }];
    }

    static #row(event: DragEvent) {
        return TreeDrag.shared.in(event.dataTransfer);
    }

    #embeds(event: DragEvent): boolean {
        if (!DroppedFiles.has(event.dataTransfer)) {
            const { path } = NoteDrop.#row(event)!;
            return EmbedLine.IMAGE.test(path) || EmbedLine.PAGE.test(path);
        }
        const items = Array.from(event.dataTransfer!.items ?? []);
        return items.length > 1 || items.some((item) => NoteDrop.DRAWN.test(item.type));
    }
}
