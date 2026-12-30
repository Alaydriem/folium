import { Prec, type EditorState, type Extension, type Line } from "@codemirror/state";
import { EditorView, keymap, type Command } from "@codemirror/view";
import { CodeBlock } from "./CodeBlock";

/** The keys that make a block of code and take it away. */
export class CodeKeys {
    private static readonly MARKS = /^(?:`{3,}|~{3,})/;
    private static readonly FENCE = /^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)*(?:`{3,}|~{3,})/;

    /** Enter behind the opening marks: the closing marks come too, so that no text is taken in. */
    static enter: Command = (view) => {
        const { state } = view;
        const { empty, head } = state.selection.main;
        if (state.readOnly || !empty || state.selection.ranges.length > 1) return false;
        const line = state.doc.lineAt(head);
        const block = CodeBlock.at(state, head);
        if (head !== line.to || !block || block.from < line.from) return false;
        const marks = CodeKeys.MARKS.exec(state.sliceDoc(block.from, line.to))?.[0];
        if (!marks || CodeKeys.#hasEnd(state, line)) return false;
        // The mark of a list stands only before its first line.
        const lead = line.text.slice(0, block.from - line.from).replace(/[^\s>]/g, " ");
        view.dispatch({
            changes: { from: head, insert: `\n${lead}\n${lead}${marks}` },
            selection: { anchor: head + 1 + lead.length },
            userEvent: "input",
            scrollIntoView: true,
        });
        return true;
    };

    /** Backspace at the start of the code: an empty block goes, and other code becomes text. */
    static backspace: Command = (view) => {
        const { state } = view;
        const { empty, head } = state.selection.main;
        if (!empty || state.selection.ranges.length > 1) return false;
        const block = CodeBlock.at(state, head);
        const code = block?.code();
        if (!block || !code || head !== code.from) return false;
        const change = code.from === code.to ? block.remove(state) : block.unwrap(state);
        if (!change) return false;
        view.dispatch(change, { scrollIntoView: true });
        return true;
    };

    static readonly extension: Extension = [
        // Before the keys of lists and quotes.
        Prec.highest(
            keymap.of([
                { key: "Enter", run: CodeKeys.enter },
                { key: "Backspace", run: CodeKeys.backspace },
            ]),
        ),
        EditorView.inputHandler.of((view, from, to, text) => CodeKeys.#typed(view, from, to, text)),
    ];

    // Closing marks that are typed right before the ones that are there take their place.
    static #typed(view: EditorView, from: number, to: number, text: string): boolean {
        const { state } = view;
        if (state.readOnly || from !== to || !/^[`~]+$/.test(text)) return false;
        const line = state.doc.lineAt(from);
        if (from !== line.to || line.number === state.doc.lines) return false;
        const next = state.doc.line(line.number + 1);
        const block = CodeBlock.at(state, from);
        if (!block?.closed || block.from >= line.from) return false;
        if (next.number !== state.doc.lineAt(block.to).number) return false;
        if (line.text + text !== next.text) return false;
        view.dispatch({
            changes: { from: line.from, to: next.from },
            selection: { anchor: line.from + next.length },
            userEvent: "input.type",
            scrollIntoView: true,
        });
        return true;
    }

    // Each whole block below has two lines with marks. One more is the end of this block, also
    // when the parser gives it to another one.
    static #hasEnd(state: EditorState, line: Line): boolean {
        let count = 0;
        for (let number = line.number + 1; number <= state.doc.lines; number += 1) {
            if (CodeKeys.FENCE.test(state.doc.line(number).text)) count += 1;
        }
        return count % 2 === 1;
    }
}
