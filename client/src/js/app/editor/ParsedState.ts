import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { Prec, type EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import type { Tree } from "@lezer/common";

/**
 * The syntax tree of the whole note. The editor reads a long note in parts, and a part that it has
 * not read yet looks like plain text, so what decides on an edit asks for the tree here.
 */
export class ParsedState {
    // The longest wait for the parser in one press, longer than any note needs.
    private static readonly LIMIT = 1000;

    // True from a wait that ran out until the end of the press that waited.
    static #late = false;

    /**
     * The keys and the paste of the Markdown language read the tree that the view holds, so the
     * view takes the finished tree before they run.
     */
    static readonly ahead = Prec.highest([
        keymap.of([
            { key: "Enter", run: (view) => ParsedState.publish(view) },
            { key: "Backspace", run: (view) => ParsedState.publish(view) },
        ]),
        EditorView.domEventHandlers({ paste: (_event, view) => ParsedState.publish(view) }),
    ]);

    /** The tree to the end of the note, or null. A later call goes on where this one stopped. */
    static tree(state: EditorState): Tree | null {
        const tree = syntaxTree(state);
        if (tree.length >= state.doc.length) return tree;
        // What one press asks for again takes what is there, so that it waits once.
        const limit = ParsedState.#late ? 0 : ParsedState.LIMIT;
        const whole = ensureSyntaxTree(state, state.doc.length, limit);
        if (!whole && !ParsedState.#late) {
            ParsedState.#late = true;
            queueMicrotask(() => (ParsedState.#late = false));
        }
        return whole;
    }

    /** The same text and selection with that tree, or null. */
    static of(state: EditorState): EditorState | null {
        if (syntaxTree(state).length >= state.doc.length) return state;
        if (!ParsedState.tree(state)) return null;
        // A state keeps the tree that it started with; the next one has the longer tree.
        return state.update({}).state;
    }

    /**
     * Gives the view the finished tree, with a transaction that changes nothing. It returns false,
     * so that a key or a paste goes on to what comes next.
     */
    static publish(view: EditorView): false {
        const { state } = view;
        if (syntaxTree(state).length < state.doc.length && ParsedState.tree(state)) {
            view.dispatch({});
        }
        return false;
    }
}
