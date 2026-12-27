import type { EditorState } from "@codemirror/state";
import { MarkSpans } from "./MarkSpans";

/** What a copy of a selection holds: the text with the marks that format it. */
export class CopyRange {
    /**
     * A run that is selected whole takes its marks into the range. A run that is selected in part
     * gets marks around the part.
     */
    static of(
        state: EditorState,
        start: number,
        end: number,
    ): { from: number; to: number; text: string; marks: number[] } {
        let from = start;
        let to = end;
        let before = "";
        let after = "";
        const spans = MarkSpans.around(state, start, end);
        // A range that ends inside a mark takes the whole mark.
        for (const [open, close] of MarkSpans.marks(spans)) {
            if (from > open && from < close) from = open;
            if (to > open && to < close) to = close;
        }
        // Inner runs first, so that an outer run sees the marks of an inner one as selected.
        for (const span of [...spans].reverse()) {
            if (to <= span.open || from >= span.close) continue;
            if (from <= span.open && to >= span.close) {
                from = Math.min(from, span.from);
                to = Math.max(to, span.to);
                continue;
            }
            if (span.name === "Heading") {
                if (from <= span.open) from = Math.min(from, span.from);
                continue;
            }
            const inside = from >= span.open && to <= span.close;
            if (inside || from >= span.open) before = state.sliceDoc(span.from, span.open) + before;
            if (inside || to <= span.close) after += state.sliceDoc(span.close, span.to);
        }
        const text = before + state.sliceDoc(from, to) + after;
        // Where the mark characters are in the text.
        const marks: number[] = [];
        for (let at = 0; at < before.length; at += 1) marks.push(at);
        for (const [open, close] of MarkSpans.marks(spans)) {
            for (let at = Math.max(open, from); at < Math.min(close, to); at += 1) {
                marks.push(before.length + at - from);
            }
        }
        for (let at = text.length - after.length; at < text.length; at += 1) marks.push(at);
        return { from, to, text, marks };
    }
}
