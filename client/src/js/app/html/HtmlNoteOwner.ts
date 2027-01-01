import type { EditorView } from "@codemirror/view";
import { EmbedLine } from "../editor/EmbedLine";
import type { LinkCache } from "../editor/LinkCache";
import type { LinkOpener } from "../editor/LinkOpener";
import type { MediaSource } from "../editor/MediaSource";
import type { HtmlDrawingOwner } from "./HtmlDrawingOwner";
import type { HtmlLink } from "./HtmlLink";

/** What drawn HTML gets from the note that is open. */
export class HtmlNoteOwner implements HtmlDrawingOwner {
    constructor(
        private readonly view: EditorView,
        private readonly media: MediaSource,
        private readonly links: LinkCache,
        private readonly opener: LinkOpener,
    ) {}

    picture(target: string): Promise<string> {
        // Asked for, so that the picture comes when its file does.
        if (!EmbedLine.REMOTE.test(target)) this.links.isGone(target);
        return this.media.url(target);
    }

    missing(raw: string): boolean {
        return this.links.isGone(raw);
    }

    follow(link: HtmlLink, event: MouseEvent): void {
        void this.opener.follow(link, event.ctrlKey || event.metaKey, event);
    }

    resized(): void {
        this.view.requestMeasure();
    }
}
