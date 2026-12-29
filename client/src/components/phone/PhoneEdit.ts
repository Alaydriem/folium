import { undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { InlineFormat } from "../../js/app/editor/InlineFormat";
import type { LineKind } from "../../js/app/editor/LineKind";
import { LineStyle } from "../../js/app/editor/LineStyle";
import { PasteHandler } from "../../js/app/editor/PasteHandler";
import { TableCellField } from "../../js/app/editor/TableCellField";

/** The tools of the bar above the keyboard, on the editor that holds the focus. */
export class PhoneEdit {
    static view(at: Element | null): EditorView | null {
        const editor = at?.closest<HTMLElement>(".cm-editor");
        return editor ? EditorView.findFromDOM(editor) : null;
    }

    /** True while the focus is in a cell of a table, where only bold and undo work. */
    static inCell(at: Element | null): boolean {
        return TableCellField.of(at) !== null;
    }

    static list(view: EditorView): void {
        PhoneEdit.turn(view, "list");
    }

    static check(view: EditorView): void {
        PhoneEdit.turn(view, "check");
    }

    static bold(view: EditorView): void {
        const cell = TableCellField.of(document.activeElement);
        if (cell) cell.mark("bold");
        else InlineFormat.toggle(view, "bold");
    }

    static attach(view: EditorView): void {
        void PasteHandler.of(view.state)?.choose(view);
    }

    static undo(view: EditorView): void {
        undo(view);
    }

    // The style of the chosen lines, or normal text when all of them have it.
    private static turn(view: EditorView, kind: LineKind): void {
        LineStyle.set(view, LineStyle.of(view.state) === kind ? "text" : kind);
    }
}
