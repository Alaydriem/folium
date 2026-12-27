import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { CopyRange } from "./CopyRange";
import { ListMark } from "./ListMark";
import { MarkFilter } from "./MarkFilter";
import { MarkKeys } from "./MarkKeys";
import { MarkRepair } from "./MarkRepair";
import { MarkSpans } from "./MarkSpans";

/** All that keeps hidden marks working: keys, the edit filter, copy and the caret. */
export class HiddenMarks {
    static extension(): Extension {
        return [
            MarkRepair.carried,
            MarkRepair.wanted,
            MarkFilter.extension,
            ListMark.extension,
            MarkKeys.extension,
            EditorView.domEventHandlers({
                copy: (event, view) => HiddenMarks.copy(event, view, false),
                cut: (event, view) => HiddenMarks.copy(event, view, true),
            }),
            // The caret shows that the next letter goes inside a run that ends here.
            EditorView.editorAttributes.compute(["selection", "doc"], (state) => {
                const { head, empty } = state.selection.main;
                const inside =
                    empty &&
                    MarkSpans.around(state, head, head).some(
                        (span) => span.name !== "Heading" && span.close === head,
                    );
                return { class: inside ? "cm-inside-run" : "" };
            }),
        ];
    }

    static copy(event: ClipboardEvent, view: EditorView, cut: boolean): boolean {
        const ranges = view.state.selection.ranges.filter((range) => !range.empty);
        if (!event.clipboardData || ranges.length === 0) return false;
        const whole = ranges.map((range) => CopyRange.of(view.state, range.from, range.to));
        event.clipboardData.setData("text/plain", whole.map((part) => part.text).join("\n"));
        event.preventDefault();
        if (cut && !view.state.readOnly) {
            view.dispatch({
                changes: whole.map(({ from, to }) => ({ from, to })),
                userEvent: "delete.cut",
            });
        }
        return true;
    }
}
