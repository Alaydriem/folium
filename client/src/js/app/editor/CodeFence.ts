import type { EditorState, TransactionSpec } from "@codemirror/state";
import { ChosenLines } from "./ChosenLines";
import { ParsedState } from "./ParsedState";

/** A block of code around whole lines. */
export class CodeFence {
    /** True when the selection is for a block and not for code inside a line. */
    static wants(state: EditorState): boolean {
        const lines = ChosenLines.of(state).filter(({ line }) => line.text.trim());
        return lines.length > 1 || CodeFence.#whole(state) !== null;
    }

    /** True when all the code of a block is selected. */
    static active(state: EditorState): boolean {
        return CodeFence.#whole(state) !== null;
    }

    static can(state: EditorState): boolean {
        if (CodeFence.#whole(state)) return true;
        const lines = ChosenLines.of(state);
        const from = lines[0].line.from;
        const to = lines[lines.length - 1].line.to;
        // Half a block inside a new one would leave an open fence, or a table with no head.
        return [from, to].every((at) => {
            const block = CodeFence.#at(state, at, /^(FencedCode|Table)$/);
            return !block || (block.from >= from && block.to <= to);
        });
    }

    static toggle(state: EditorState): TransactionSpec {
        const { doc } = state;
        const whole = CodeFence.#whole(state);
        if (whole) {
            const first = doc.lineAt(whole.from);
            const last = doc.lineAt(whole.to);
            const lead = first.text.slice(0, first.text.search(/[`~]{3}/));
            // The first line of code takes the place of the fence behind the mark of a list.
            const listed = /[^\s>]/.test(lead);
            const inner = /^[\s>]*/.exec(doc.line(first.number + 1).text)![0].length;
            const open = first.from + (listed ? lead.length : 0);
            const start = first.to + 1 + (listed ? Math.min(lead.length, inner) : 0);
            return {
                changes: [
                    { from: open, to: start },
                    { from: last.from - 1, to: last.to },
                ],
                selection: { anchor: open, head: last.from - 1 - (start - open) },
                userEvent: "format",
            };
        }
        const lines = ChosenLines.of(state);
        const from = lines[0].line.from;
        const to = lines[lines.length - 1].line.to;
        const inside = state.sliceDoc(from, to).match(/`{3,}/g) ?? [];
        const fence = "`".repeat(Math.max(3, ...inside.map((run) => run.length + 1)));
        // A block inside a quote stays in the quote.
        const quotes = lines.map(({ line }) => /^(?: {0,3}> ?)*/.exec(line.text)![0]);
        const quote = quotes.every((found) => found.trim()) ? quotes[0] : "";
        const open = `${quote}${fence}\n`;
        return {
            changes: [
                { from, insert: open },
                { from: to, insert: `\n${quote}${fence}` },
            ],
            selection: { anchor: from + open.length, head: to + open.length },
            userEvent: "format",
        };
    }

    // The block whose code is selected from its first word to its last.
    static #whole(state: EditorState): { from: number; to: number } | null {
        const { from, to, empty } = state.selection.main;
        if (empty) return null;
        const block = CodeFence.#at(state, from);
        if (!block?.closed) return null;
        const start = state.doc.lineAt(block.from).to + 1;
        const end = state.doc.lineAt(block.to).from - 1;
        if (start > end || from < start || to > end) return null;
        const rest = state.sliceDoc(start, from) + state.sliceDoc(to, end);
        return /^[\s>]*$/.test(rest) ? block : null;
    }

    static #at(
        state: EditorState,
        at: number,
        names = /^FencedCode$/,
    ): { from: number; to: number; closed: boolean } | null {
        const tree = ParsedState.tree(state);
        if (!tree) return null;
        for (const side of [1, -1] as const) {
            let node = tree.resolveInner(at, side);
            while (!names.test(node.name) && node.parent) node = node.parent;
            if (!names.test(node.name)) continue;
            const closed = node.getChildren("CodeMark").length === 2;
            return { from: node.from, to: node.to, closed };
        }
        return null;
    }
}
