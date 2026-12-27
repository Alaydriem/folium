import { undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { InlineFormat } from "../../js/app/editor/InlineFormat";
import type { LineKind } from "../../js/app/editor/LineKind";
import { LineStyle } from "../../js/app/editor/LineStyle";
import { LinkFormat } from "../../js/app/editor/LinkFormat";
import { ParsedState } from "../../js/app/editor/ParsedState";
import { PasteHandler } from "../../js/app/editor/PasteHandler";

/** The tools of the bar above the keyboard, on the editor that holds the focus. */
export class PhoneEdit {
    static view(at: Element | null): EditorView | null {
        const editor = at?.closest<HTMLElement>(".cm-editor");
        return editor ? EditorView.findFromDOM(editor) : null;
    }

    static link(view: EditorView): void {
        LinkFormat.make(view);
    }

    static list(view: EditorView): void {
        PhoneEdit.turn(view, "list");
    }

    static check(view: EditorView): void {
        PhoneEdit.turn(view, "check");
    }

    static bold(view: EditorView): void {
        InlineFormat.toggle(view, "bold");
    }

    static attach(view: EditorView): void {
        void PasteHandler.of(view.state)?.choose(view);
    }

    static undo(view: EditorView): void {
        undo(view);
    }

    // The style of the chosen lines, or normal text when all of them have it.
    private static turn(view: EditorView, kind: LineKind): void {
        // On a slow phone the line may not be read yet, and its box would not be known.
        const state = ParsedState.upTo(view.state, view.state.selection.main.to) ?? view.state;
        LineStyle.set(view, LineStyle.of(state) === kind ? "text" : kind);
    }
}
