import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { HtmlDrawing } from "./HtmlDrawing";

/** One block of HTML of a note, with whole lines. */
export class HtmlBlock {
    // A longer block is no page decoration, and would be slow to draw.
    private static readonly MOST_LINES = 1000;
    private static readonly MOST_LETTERS = 100_000;
    // All blocks of a note together. What comes after stays text, so that each note opens.
    private static readonly MOST_IN_NOTE = 500_000;

    private constructor(
        readonly from: number,
        readonly to: number,
        readonly source: string,
        // False for a block that stays text.
        readonly shows: boolean,
        // False for a block that stays text only because there is too much HTML before it.
        private readonly tried: boolean,
    ) {}

    /**
     * The blocks of the part of the note that is parsed. Where there were blocks `before`, the
     * parser first gets to the end, so that a block does not go away because it is behind.
     */
    static all(state: EditorState, before: readonly HtmlBlock[] = []): HtmlBlock[] {
        const whole = before.length
            ? ensureSyntaxTree(state, state.doc.length, Number.POSITIVE_INFINITY)
            : null;
        const tree = whole ?? syntaxTree(state);
        const partial = tree.length < state.doc.length;
        const tried = before.filter((block) => block.tried);
        const known = new Map(tried.map((block) => [block.source, block.shows]));
        const found: HtmlBlock[] = [];
        let letters = 0;
        for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
            if (node.name !== "HTMLBlock" || (partial && node.to >= tree.length)) continue;
            const first = state.doc.lineAt(node.from);
            const last = state.doc.lineAt(node.to);
            const source = state.sliceDoc(first.from, last.to);
            const short =
                last.number - first.number < HtmlBlock.MOST_LINES &&
                source.length <= HtmlBlock.MOST_LETTERS;
            if (short) letters += source.length;
            const tries = short && letters <= HtmlBlock.MOST_IN_NOTE;
            const shows = tries && (known.get(source) ?? HtmlDrawing.shows(source));
            found.push(new HtmlBlock(first.from, last.to, source, shows, tries));
        }
        return found;
    }

    /** True when an end of this range is between the first and the last letter. */
    cut(from: number, to: number): boolean {
        return (from > this.from && from < this.to) || (to > this.from && to < this.to);
    }
}
