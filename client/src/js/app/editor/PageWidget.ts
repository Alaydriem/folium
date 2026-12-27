import { WidgetType } from "@codemirror/view";

/** The room of one embedded page. The page itself lies over it, so it keeps its state. */
export class PageWidget extends WidgetType {
    constructor(
        readonly target: string,
        private readonly height: (target: string) => number,
    ) {
        super();
    }

    eq(other: PageWidget): boolean {
        return other.target === this.target;
    }

    toDOM(): HTMLElement {
        const room = document.createElement("div");
        room.className = "cm-embed cm-page-room";
        room.dataset.embed = this.target;
        room.style.height = `${this.height(this.target)}px`;
        return room;
    }

    get estimatedHeight(): number {
        return this.height(this.target);
    }
}
