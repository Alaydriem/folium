import { WidgetType, type EditorView } from "@codemirror/view";
import { ImageBox } from "./ImageBox";
import type { MediaSource } from "./MediaSource";

export class ImageWidget extends WidgetType {
    constructor(
        private readonly media: MediaSource,
        private readonly target: string,
        private readonly alt: string,
        private readonly block: boolean,
    ) {
        super();
    }

    eq(other: ImageWidget): boolean {
        return other.target === this.target && other.alt === this.alt && other.block === this.block;
    }

    toDOM(view: EditorView): HTMLElement {
        const box = new ImageBox(
            () => this.media.url(this.target),
            this.alt,
            this.target,
            () => view.requestMeasure(),
        ).element();
        if (!this.block) return box;
        const holder = document.createElement("div");
        holder.className = "cm-embed";
        holder.append(box);
        if (this.#caption()) {
            const caption = document.createElement("div");
            caption.className = "cm-caption";
            caption.textContent = this.alt;
            holder.append(caption);
        }
        return holder;
    }

    // A name of a file or a width in pixels is not a caption.
    #caption(): boolean {
        const text = this.alt.trim();
        const isName = /^\d+(x\d+)?$|\.(png|jpe?g|gif|webp|svg)$/i.test(text);
        return text !== "" && !isName && !this.#added();
    }

    // The link that Folium writes for an added picture has the name of its file as the text.
    #added(): boolean {
        const address = /\]\((?:[^)]*\/)?\.attachments\/[^/)]+\.(?:md|markdown)\/([^/)]+)\)$/i.exec(
            this.target,
        );
        if (!address) return false;
        let name: string;
        try {
            name = decodeURIComponent(address[1]);
        } catch {
            return false;
        }
        const stem = name.slice(0, name.lastIndexOf(".")).replaceAll("`", "'");
        // A file that got a number beside another of its name keeps the text of its link.
        return this.alt === stem || this.alt === stem.replace(/ \d+$/, "");
    }

    get estimatedHeight(): number {
        return this.block ? 320 : -1;
    }
}
