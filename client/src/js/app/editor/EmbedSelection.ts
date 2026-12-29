import { Facet, type EditorState } from "@codemirror/state";
import { EmbedBlocks } from "./EmbedBlocks";
import { EmbedLine } from "./EmbedLine";
import { ParsedState } from "./ParsedState";

/**
 * The picture or page that is selected. It is the one whose text is exactly the selection: the
 * whole line of an embed, or the mark of a picture in running text.
 */
export class EmbedSelection {
    /** Says whether an embed names a file that is not there. Such an embed is only text. */
    static readonly gone = Facet.define<(target: string) => boolean, (target: string) => boolean>({
        combine: (given) => given[0] ?? (() => false),
    });

    private constructor(
        readonly from: number,
        readonly to: number,
        // True for a whole line, with the picture or page under it.
        readonly block: boolean,
        readonly embed: EmbedLine,
    ) {}

    static at(state: EditorState): EmbedSelection | null {
        const { main, ranges } = state.selection;
        if (main.empty || ranges.length > 1) return null;
        const { from, to } = main;
        const line = state.doc.lineAt(from);
        if (to > line.to) return null;
        const text = state.sliceDoc(from, to);
        const embed = EmbedLine.parse(text);
        if (!embed || state.facet(EmbedSelection.gone)(embed.target)) return null;
        if (from === line.from && to === line.to) {
            return EmbedBlocks.inCode(state, from)
                ? null
                : new EmbedSelection(from, to, true, embed);
        }
        // In running text only a picture is drawn, and only from the mark of Markdown.
        if (embed.kind !== "image" || line.text.trim() === text) return null;
        const tree = ParsedState.tree(state);
        if (!tree) return null;
        for (let node = tree.resolveInner(from, 1); node.parent; node = node.parent) {
            if (node.name !== "Image" || node.from !== from || node.to !== to) continue;
            return new EmbedSelection(from, to, false, embed);
        }
        return null;
    }
}
