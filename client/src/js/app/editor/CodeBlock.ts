import {
    EditorSelection,
    type EditorState,
    type Line,
    type TransactionSpec,
} from "@codemirror/state";
import type { Command } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { BlockLines } from "./BlockLines";
import { ParsedState } from "./ParsedState";

type Range = { from: number; to: number };

/** A fenced block of code of a note, as it is in one state of the editor. */
export class CodeBlock {
    readonly from: number;
    readonly to: number;
    readonly closed: boolean;
    readonly language: string;
    readonly #code: Range | null;
    // The numbers of the first and the last line of code.
    readonly #first: number;
    readonly #last: number;
    // The parser leaves the marks of a quote and the indent of a list out of these.
    readonly #parts: Range[];
    // How far the opening marks stand in from their list or quote. The parser leaves as many
    // spaces in each line of code.
    readonly #indent: number;

    private constructor(state: EditorState, node: SyntaxNode) {
        const { doc } = state;
        this.from = node.from;
        this.to = node.to;
        this.closed = node.getChildren("CodeMark").length === 2;
        const info = node.getChild("CodeInfo");
        this.language = info ? state.sliceDoc(info.from, info.to).split(/\s/)[0] : "";
        this.#parts = node.getChildren("CodeText").map(({ from, to }) => ({ from, to }));
        this.#first = doc.lineAt(node.from).number + 1;
        this.#last = doc.lineAt(node.to).number - (this.closed ? 1 : 0);
        this.#indent = CodeBlock.#indentOf(state, node);
        this.#code = this.#range(state);
    }

    /** The fenced block at this place, or null. */
    static at(state: EditorState, pos: number): CodeBlock | null {
        const tree = ParsedState.tree(state);
        if (!tree) return null;
        for (const side of [1, -1] as const) {
            let node: SyntaxNode | null = tree.resolveInner(pos, side);
            // The code of a block is read in its own language too, and that can have blocks.
            let outermost: SyntaxNode | null = null;
            for (; node; node = node.parent) if (node.name === "FencedCode") outermost = node;
            if (outermost) return new CodeBlock(state, outermost);
        }
        return null;
    }

    /** Ctrl+A: the code of the block first, and the whole note when that is selected. */
    static selectAll: Command = (view) => {
        const { state } = view;
        const { from, to } = state.selection.main;
        const code = CodeBlock.at(state, from)?.code();
        const narrow =
            code && from >= code.from && to <= code.to && (from > code.from || to < code.to);
        const selection = narrow
            ? EditorSelection.range(code.from, code.to)
            : EditorSelection.range(0, state.doc.length);
        view.dispatch({ selection, userEvent: "select" });
        return true;
    };

    /** The code without its marks and without what stands before each of its lines. */
    text(state: EditorState): string {
        return this.#lines(state, this.#last).join("\n");
    }

    /** The block with both its marks, as it is written outside a list or a quote. */
    whole(state: EditorState): string {
        const opening = state.sliceDoc(this.from, state.doc.lineAt(this.from).to);
        const last = this.end(state).number - (this.closed ? 1 : 0);
        const marks = /^(`+|~+)/.exec(opening)![0];
        return [opening, ...this.#lines(state, last), marks].join("\n");
    }

    #lines(state: EditorState, last: number): string[] {
        const lines: string[] = [];
        for (let number = this.#first; number <= last; number += 1) {
            const line = state.doc.line(number);
            const own = this.#parts.map(({ from, to }) =>
                state.sliceDoc(
                    Math.max(from, line.from),
                    Math.max(line.from, Math.min(to, line.to)),
                ),
            );
            const code = own.join("");
            const spaces = /^ */.exec(code)![0].length;
            lines.push(code.slice(Math.min(spaces, this.#indent)));
        }
        return lines;
    }

    /** From the first word of the code to its end, or null when it has no line of code. */
    code(): Range | null {
        return this.#code;
    }

    select(state: EditorState): TransactionSpec | null {
        const code = this.code();
        if (!code) return null;
        return { selection: { anchor: code.from, head: code.to }, userEvent: "select" };
    }

    /**
     * Takes the block out. Without closing marks it reaches to the end of the note, so then only
     * the lines to the first empty one go.
     */
    remove(state: EditorState) {
        if (state.readOnly) return null;
        const { doc } = state;
        const first = doc.lineAt(this.from);
        const last = this.end(state);
        // The mark of a list before the block is not a part of it, so it stays.
        const listed = /[^\s>]/.test(first.text.slice(0, this.from - first.from));
        const changes = listed
            ? { from: this.from, to: last.to }
            : BlockLines.out(state, first.number, last.number);
        return { changes, selection: { anchor: changes.from }, userEvent: "delete" };
    }

    /** Takes the marks away and leaves the code. Null inside a list or a quote. */
    unwrap(state: EditorState): TransactionSpec | null {
        const { doc } = state;
        const first = doc.lineAt(this.from);
        if (state.readOnly || first.from !== this.from || first.number === doc.lines) return null;
        const last = doc.lineAt(this.to);
        const changes = [{ from: first.from, to: first.to + 1 }];
        if (this.closed) changes.push({ from: last.from - 1, to: last.to });
        return { changes, userEvent: "delete" };
    }

    static #indentOf(state: EditorState, node: SyntaxNode): number {
        const line = state.doc.lineAt(node.from);
        const column = node.from - line.from;
        for (let outer = node.parent; outer; outer = outer.parent) {
            if (outer.name === "Blockquote") {
                const marks = /^.*> ?/.exec(line.text.slice(0, column));
                return column - (marks?.[0].length ?? 0);
            }
            if (outer.name === "ListItem") {
                const mark = outer.getChild("ListMark")!;
                const first = state.doc.lineAt(mark.from);
                const end = mark.to - first.from;
                const rest = first.text.slice(end);
                const blank = /^[ \t]*/.exec(rest)![0].length;
                const markEnd = CodeBlock.#columnOf(first.text, end);
                const spaces = CodeBlock.#columnOf(first.text, end + blank) - markEnd;
                // With nothing or with indented code behind the mark, one space belongs to it.
                const own = spaces <= 4 && blank < rest.length ? spaces : 1;
                return Math.max(0, CodeBlock.#columnOf(line.text, column) - markEnd - own);
            }
        }
        return column;
    }

    // Where the character at `offset` stands, with a stop for a tab after each 4 columns.
    static #columnOf(text: string, offset: number): number {
        let column = 0;
        for (const character of text.slice(0, offset)) {
            column += character === "\t" ? 4 - (column % 4) : 1;
        }
        return column;
    }

    #range(state: EditorState): Range | null {
        if (this.#first > this.#last) return null;
        const first = state.doc.line(this.#first);
        const start = this.#parts[0]?.from;
        return {
            from: start !== undefined && start <= first.to ? start : first.to,
            to: state.doc.line(this.#last).to,
        };
    }

    /** The last line that goes with the block. */
    end(state: EditorState): Line {
        const { doc } = state;
        if (this.closed) return doc.lineAt(this.to);
        let last = doc.lineAt(this.from);
        while (last.number < this.#last) {
            const next = doc.line(last.number + 1);
            if (BlockLines.empty(next.text)) break;
            last = next;
        }
        return last;
    }
}
