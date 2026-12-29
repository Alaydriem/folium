import type { EditorState } from "@codemirror/state";
import type { FormatSpan } from "./FormatSpan";
import { ParsedState } from "./ParsedState";

/** The runs whose marks stay hidden: bold, italic, strikethrough, inline code and headings. */
export class MarkSpans {
    static readonly MARKS = ["StrongEmphasis", "Emphasis", "Strikethrough", "InlineCode"];

    /** The runs on the lines of [from, to], outer ones first. */
    static around(state: EditorState, from: number, to: number): FormatSpan[] {
        const low = state.doc.lineAt(from).from;
        const high = state.doc.lineAt(to).to;
        const found: FormatSpan[] = [];
        ParsedState.tree(state)?.iterate({
            from: low,
            to: high,
            enter: (node) => {
                if (MarkSpans.MARKS.includes(node.name)) {
                    const open = node.node.firstChild;
                    const close = node.node.lastChild;
                    if (!open || !close || open.from === close.from) return;
                    found.push({
                        name: node.name as FormatSpan["name"],
                        from: open.from,
                        open: open.to,
                        close: close.from,
                        to: close.to,
                    });
                } else if (node.name.startsWith("ATXHeading")) {
                    const mark = node.node.firstChild;
                    if (!mark) return;
                    const spaced = state.sliceDoc(mark.to, mark.to + 1) === " ";
                    found.push({
                        name: "Heading",
                        from: mark.from,
                        open: spaced ? mark.to + 1 : mark.to,
                        close: node.to,
                        to: node.to,
                    });
                }
            },
        });
        return found;
    }

    /** The mark characters of the runs, as ranges. */
    static marks(spans: FormatSpan[]): [number, number][] {
        return spans
            .flatMap((span): [number, number][] => [
                [span.from, span.open],
                [span.close, span.to],
            ])
            .filter(([from, to]) => from < to);
    }
}
