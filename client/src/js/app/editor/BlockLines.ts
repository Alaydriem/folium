import type { EditorState } from "@codemirror/state";

/** The lines that one block of a note takes. */
export class BlockLines {
    private static readonly EMPTY = /^[\s>]*$/;

    /** True for a line with no words. The marks of a quote are none. */
    static empty(text: string): boolean {
        return BlockLines.EMPTY.test(text);
    }

    /** The range that takes these lines out, with one of two empty lines around them. */
    static out(state: EditorState, first: number, last: number): { from: number; to: number } {
        const { doc } = state;
        const above = first > 1 ? doc.line(first - 1).text : null;
        const below = last < doc.lines ? doc.line(last + 1).text : null;
        if (
            above !== null &&
            below !== null &&
            BlockLines.empty(above) &&
            BlockLines.empty(below)
        ) {
            // The one that is deeper in a quote goes, so that the quote stays apart.
            const depth = (text: string) => text.split(">").length;
            if (depth(above) > depth(below)) first -= 1;
            else last += 1;
        }
        const from = doc.line(first).from;
        const to = doc.line(last).to;
        if (last < doc.lines) return { from, to: to + 1 };
        return { from: Math.max(0, from - 1), to };
    }
}
