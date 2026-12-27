import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

/** A state whose syntax tree is known far enough. The editor reads a long note in parts. */
export class ParsedState {
    // Longer than any note needs, and short enough that a press never hangs.
    private static readonly LIMIT = 1000;

    /** The same text and selection with its tree up to the line of `to`, or null. */
    static upTo(state: EditorState, to: number): EditorState | null {
        const end = state.doc.lineAt(to).to;
        if (syntaxTree(state).length >= end) return state;
        if (!ensureSyntaxTree(state, end, ParsedState.LIMIT)) return null;
        // A state keeps the tree that it started with; the next one has the longer tree.
        return state.update({}).state;
    }
}
