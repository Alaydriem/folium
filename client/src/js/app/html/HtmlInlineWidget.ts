import { WidgetType, type EditorView } from "@codemirror/view";
import { HtmlDrawing } from "./HtmlDrawing";
import type { HtmlDrawingOwner } from "./HtmlDrawingOwner";
import type { HtmlTag } from "./HtmlTag";

/** A picture or a line break of HTML in running text, in the place of its tag. */
export class HtmlInlineWidget extends WidgetType {
    constructor(
        private readonly tag: HtmlTag,
        private readonly source: string,
        private readonly owner: (view: EditorView) => HtmlDrawingOwner,
        // Another number when a file is gone or back.
        private readonly flips: number,
    ) {
        super();
    }

    eq(other: HtmlInlineWidget): boolean {
        return other.source === this.source && other.flips === this.flips;
    }

    toDOM(view: EditorView): HTMLElement {
        const holder = document.createElement("span");
        holder.append(
            this.tag.name === "br"
                ? document.createElement("br")
                : HtmlDrawing.image(this.tag, this.owner(view)),
        );
        return holder;
    }

    get lineBreaks(): number {
        return this.tag.name === "br" ? 1 : 0;
    }

    ignoreEvent(): boolean {
        return false;
    }
}
