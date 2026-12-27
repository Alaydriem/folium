import { WidgetType, type EditorView } from "@codemirror/view";

/** A task box. A click writes the other mark into the text. */
export class CheckboxWidget extends WidgetType {
    constructor(private readonly checked: boolean) {
        super();
    }

    eq(other: CheckboxWidget): boolean {
        return other.checked === this.checked;
    }

    toDOM(view: EditorView): HTMLElement {
        const box = document.createElement("input");
        box.type = "checkbox";
        box.className = "cm-task";
        box.checked = this.checked;
        box.addEventListener("mousedown", (event) => event.preventDefault());
        box.addEventListener("click", (event) => {
            event.preventDefault();
            if (view.state.readOnly) return;
            const at = view.posAtDOM(box) + 1;
            view.dispatch({
                changes: { from: at, to: at + 1, insert: this.checked ? " " : "x" },
                userEvent: "format.task",
            });
        });
        return box;
    }

    ignoreEvent(): boolean {
        return true;
    }
}
