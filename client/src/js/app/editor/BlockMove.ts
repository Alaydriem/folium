import { isolateHistory } from "@codemirror/commands";
import type { EditorState, TransactionSpec } from "@codemirror/state";
import { BlockLines } from "./BlockLines";
import type { CodeBlock } from "./CodeBlock";
import { EmbedPlace } from "./EmbedPlace";
import { ParsedState } from "./ParsedState";

/** One block of a note that goes to another place in it: code, or a picture or page. */
export class BlockMove {
    // Nothing goes into the middle of these.
    private static readonly WHOLE =
        /^(FencedCode|CodeBlock|Table|HTMLBlock|CommentBlock|SetextHeading[12])$/;
    // A line that makes a heading of the text right above it.
    private static readonly UNDERLINE = /^ {0,3}(-+|=+)[ \t]*$/;

    private constructor(
        // The numbers of its lines.
        readonly first: number,
        readonly last: number,
        private readonly text: string,
        private readonly out: { from: number; to: number },
        // It stands apart from the text around it, and stays so.
        private readonly apart: boolean,
        // Where the selection is afterwards, from the start of the text.
        private readonly chosen: { anchor: number; head: number },
    ) {}

    static code(state: EditorState, block: CodeBlock): BlockMove | null {
        const change = block.remove(state);
        if (!change) return null;
        const text = block.whole(state);
        const first = state.doc.lineAt(block.from).number;
        const last = block.end(state).number;
        const listed = change.changes.from > state.doc.line(first).from;
        const apart = listed || BlockMove.#apart(state, first, last);
        const start = text.indexOf("\n") + 1;
        const chosen = { anchor: start, head: start };
        const out = listed ? change.changes : BlockMove.#out(state, first, last);
        return new BlockMove(first, last, text, out, apart, chosen);
    }

    /** The line with this number holds only a picture or a page. */
    static embed(state: EditorState, number: number): BlockMove | null {
        if (state.readOnly) return null;
        // An indent would make code of it in another place.
        const text = state.doc.line(number).text.trim();
        const apart = BlockMove.#apart(state, number, number);
        const out = BlockMove.#out(state, number, number);
        const chosen = { anchor: 0, head: text.length };
        return new BlockMove(number, number, text, out, apart, chosen);
    }

    /**
     * The lines around this one that stay together. `null` when the note is not read far enough
     * to know. The fields at the top of a note give 0 as their first line.
     */
    static together(state: EditorState, number: number): { first: number; last: number } | null {
        const tree = ParsedState.tree(state);
        if (!tree) return null;
        const { doc } = state;
        const line = doc.line(number);
        const fields = EmbedPlace.frontMatter(state);
        if (line.from < fields) return { first: 0, last: doc.lineAt(fields).number };
        let first = number;
        let last = number;
        tree.iterate({
            from: line.from,
            to: line.to,
            enter: (node) => {
                if (!BlockMove.WHOLE.test(node.name)) return true;
                first = Math.min(first, doc.lineAt(node.from).number);
                last = Math.max(last, doc.lineAt(node.to).number);
                return false;
            },
        });
        return { first, last };
    }

    /**
     * The change that puts the block under the line with the number `above`, or on top of the note
     * for 0. `null` where the block is already.
     */
    to(state: EditorState, above: number): TransactionSpec | null {
        const { doc } = state;
        if (this.#stays(state, above)) return null;
        const before = above > 0 ? doc.line(above) : null;
        const after = above < doc.lines ? doc.line(above + 1) : null;
        const lead = before && this.#gapUnder(state, before.number, before.text) ? "\n" : "";
        const tail = after && this.#gapOver(after.text) ? "\n" : "";
        const insert = before
            ? `\n${lead}${this.text}${tail}`
            : `${this.text}${after ? "\n" : ""}${tail}`;
        const place = before ? before.to : 0;
        const changes = state.changes([this.out, { from: place, insert }]);
        const start = changes.mapPos(place, -1) + (before ? 1 + lead.length : 0);
        return {
            changes,
            selection: { anchor: start + this.chosen.anchor, head: start + this.chosen.head },
            annotations: isolateHistory.of("full"),
            // Not an edit of text: the marks around it stay as they are.
            userEvent: "rearrange.block",
            scrollIntoView: true,
        };
    }

    // The empty lines around the block belong to its place.
    #stays(state: EditorState, above: number): boolean {
        const { doc } = state;
        let first = this.first;
        let last = this.last;
        while (first > 1 && BlockLines.empty(doc.line(first - 1).text)) first -= 1;
        while (last < doc.lines && BlockLines.empty(doc.line(last + 1).text)) last += 1;
        return above >= first - 1 && above <= last;
    }

    #gapUnder(state: EditorState, number: number, text: string): boolean {
        if (BlockLines.empty(text)) return false;
        // A line right under a table would be one more row of it.
        return this.apart || EmbedPlace.inTable(state, number);
    }

    #gapOver(text: string): boolean {
        if (BlockLines.empty(text)) return false;
        return this.apart || BlockMove.UNDERLINE.test(text);
    }

    // At an edge of the note the empty line beside the block goes along, which would else be left
    // there alone.
    static #out(state: EditorState, first: number, last: number): { from: number; to: number } {
        const { doc } = state;
        const empty = (number: number) => BlockLines.empty(doc.line(number).text);
        if (first === 1 && last < doc.lines && empty(last + 1)) last += 1;
        else if (last === doc.lines && first > 1 && empty(first - 1)) first -= 1;
        else return BlockLines.out(state, first, last);
        const from = doc.line(first).from;
        if (last < doc.lines) return { from, to: doc.line(last + 1).from };
        return { from: Math.max(0, from - 1), to: doc.length };
    }

    static #apart(state: EditorState, first: number, last: number): boolean {
        const { doc } = state;
        const above = first === 1 || BlockLines.empty(doc.line(first - 1).text);
        const below = last === doc.lines || BlockLines.empty(doc.line(last + 1).text);
        return above && below;
    }
}
