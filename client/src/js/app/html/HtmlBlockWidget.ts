import { WidgetType, type EditorView } from "@codemirror/view";
import type { HtmlBlock } from "./HtmlBlock";
import { HtmlDrawing } from "./HtmlDrawing";
import type { HtmlDrawingOwner } from "./HtmlDrawingOwner";

/** What a drawn block asks of its editor. */
export interface HtmlBlockWidgetOwner {
    drawingOwner(view: EditorView): HtmlDrawingOwner;
    press(view: EditorView, dom: HTMLElement, event: MouseEvent): void;
    menu(view: EditorView, dom: HTMLElement, event: MouseEvent): void;
    edit(view: EditorView, from: number): void;
}

/** A block of HTML as it reads, in the place of its text. */
export class HtmlBlockWidget extends WidgetType {
    constructor(
        private readonly owner: HtmlBlockWidgetOwner,
        private readonly block: HtmlBlock,
        private readonly selected: boolean,
        private readonly answers: number,
    ) {
        super();
    }

    eq(other: HtmlBlockWidget): boolean {
        return this.#sameDrawing(other) && other.selected === this.selected;
    }

    toDOM(view: EditorView): HTMLElement {
        const dom = document.createElement("div");
        dom.className = "cm-html-block";
        dom.classList.toggle("cm-selected", this.selected);
        const drawn = HtmlDrawing.draw(this.block.source, this.owner.drawingOwner(view));
        if (drawn) dom.append(drawn);
        dom.addEventListener("mousedown", (event) => this.owner.press(view, dom, event));
        dom.addEventListener("contextmenu", (event) => this.owner.menu(view, dom, event));
        if (!view.state.readOnly) this.#editable(view, dom);
        return dom;
    }

    // The pictures and the open parts stay when only the selection moves.
    updateDOM(dom: HTMLElement, _view: EditorView, from: HtmlBlockWidget): boolean {
        if (!this.#sameDrawing(from)) return false;
        dom.classList.toggle("cm-selected", this.selected);
        return true;
    }

    ignoreEvent(): boolean {
        return true;
    }

    #sameDrawing(other: HtmlBlockWidget): boolean {
        return other.block.source === this.block.source && other.answers === this.answers;
    }

    // The place of the block is read at the time of the click, because edits move it.
    #editable(view: EditorView, dom: HTMLElement): void {
        const edit = () => this.owner.edit(view, view.posAtDOM(dom));
        const button = document.createElement("button");
        button.type = "button";
        button.className = "cm-html-edit";
        button.textContent = "Edit HTML";
        button.addEventListener("click", edit);
        dom.append(button);
        dom.addEventListener("dblclick", (event) => {
            if (!(event.target as Element).closest("summary, .cm-link, button")) edit();
        });
    }
}
