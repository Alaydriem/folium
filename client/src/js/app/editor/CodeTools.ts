import { Facet, type Extension } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import { GlyphPaths } from "../../../components/look/parts/GlyphPaths";
import type { Overlays } from "../overlay/Overlays";
import { BlockDrag } from "./BlockDrag";
import { BlockMove } from "./BlockMove";
import { CodeBlock } from "./CodeBlock";

/** The controls of a block of code, at the right of its first line. */
export class CodeTools extends WidgetType {
    static readonly #overlays = Facet.define<() => Overlays | undefined>();

    /**
     * `on` shows the row for the cursor. It is there also while it does not show, so that no line
     * changes its height when it comes and goes.
     */
    constructor(
        private readonly on: boolean,
        private readonly editable: boolean,
    ) {
        super();
    }

    /** What the row needs of the editor: a place to say things, and the pointer over a block. */
    static extension(overlays: () => Overlays | undefined): Extension {
        return [
            CodeTools.#overlays.of(overlays),
            EditorView.domEventHandlers({
                mouseover: (event, view) => CodeTools.#over(view, event.target),
                mouseleave: (_, view) => CodeTools.#over(view, null),
            }),
        ];
    }

    eq(other: CodeTools): boolean {
        return other.on === this.on && other.editable === this.editable;
    }

    toDOM(view: EditorView): HTMLElement {
        // The row lies over the line. Its place in the text is an empty element, so that the
        // cursor at the end of the line stands beside the words and not beside the row.
        const place = document.createElement("span");
        const row = place.appendChild(document.createElement("span"));
        row.className = "cm-code-tools";
        row.classList.toggle("cm-code-tools-on", this.on);
        if (this.editable) {
            const grip = this.#button(row, "Move this code block");
            grip.className = "cm-code-grip";
            this.#icon(grip, GlyphPaths.all.grip);
            BlockDrag.handle(grip, view, () => {
                const block = this.#block(view, row);
                return block && BlockMove.code(view.state, block);
            });
        }
        const copy = this.#button(row, "Copy this code", () => this.#copy(view, row));
        this.#icon(copy, GlyphPaths.all.copy);
        if (this.editable) {
            const remove = this.#button(row, "Delete this code block", () =>
                this.#delete(view, row),
            );
            this.#icon(remove, GlyphPaths.all.trash);
        }
        return place;
    }

    // The same elements stay while only the cursor moves, so that a press is not lost.
    updateDOM(dom: HTMLElement): boolean {
        const editable = dom.querySelector('[aria-label="Delete this code block"]') !== null;
        if (editable !== this.editable) return false;
        dom.firstElementChild!.classList.toggle("cm-code-tools-on", this.on);
        return true;
    }

    ignoreEvent(): boolean {
        return true;
    }

    // The lines of a block are siblings, so a style alone cannot tell that one of them is under
    // the pointer.
    static #over(view: EditorView, target: EventTarget | null): boolean {
        for (const row of view.contentDOM.querySelectorAll(".cm-code-tools-over")) {
            row.classList.remove("cm-code-tools-over");
        }
        let line = target instanceof Element ? target.closest(".cm-codeblock") : null;
        while (line && !line.classList.contains("cm-codeblock-first")) {
            line = line.previousElementSibling;
        }
        line?.querySelector(".cm-code-tools")?.classList.add("cm-code-tools-over");
        return false;
    }

    #button(row: HTMLElement, label: string, run?: () => void): HTMLButtonElement {
        const button = row.appendChild(document.createElement("button"));
        button.type = "button";
        button.setAttribute("aria-label", label);
        button.title = label;
        // The focus and the keyboard of a phone stay in the text.
        for (const type of ["pointerdown", "mousedown"]) {
            button.addEventListener(type, (event) => event.preventDefault());
        }
        if (run) button.addEventListener("click", run);
        return button;
    }

    #icon(button: HTMLButtonElement, shape: string): void {
        const namespace = "http://www.w3.org/2000/svg";
        const drawn = button.appendChild(document.createElementNS(namespace, "svg"));
        drawn.setAttribute("viewBox", "0 0 256 256");
        drawn.setAttribute("aria-hidden", "true");
        drawn.appendChild(document.createElementNS(namespace, "path")).setAttribute("d", shape);
    }

    // Read at the press: the text can have changed since the row was made.
    #block(view: EditorView, row: HTMLElement): CodeBlock | null {
        return CodeBlock.at(view.state, view.posAtDOM(row));
    }

    // The code is selected too, which shows what was copied. The focus stays where it is, so that
    // a phone does not open its keyboard.
    #copy(view: EditorView, row: HTMLElement): void {
        const block = this.#block(view, row);
        if (!block) return;
        const chosen = block.select(view.state);
        if (chosen) view.dispatch(chosen);
        const say = (words: string) =>
            view.state.facet(CodeTools.#overlays)[0]?.()?.toast.show(words);
        navigator.clipboard.writeText(block.text(view.state)).then(
            () => say("Code copied"),
            () => say("Could not copy the code"),
        );
    }

    #delete(view: EditorView, row: HTMLElement): void {
        const change = this.#block(view, row)?.remove(view.state);
        if (!change) return;
        view.dispatch(change);
        view.focus();
    }
}
