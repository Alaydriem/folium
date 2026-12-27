import { EditorSelection, type EditorState, type SelectionRange } from "@codemirror/state";
import { EmbedBlocks } from "./EmbedBlocks";
import { EmbedLine } from "./EmbedLine";
import { EmbedSelection } from "./EmbedSelection";

/**
 * Where arrow up or down goes around the pictures and pages on their own lines. The line of one
 * has almost no height, so the editor's own movement by pixels would jump over it.
 */
export class EmbedArrow {
    /**
     * `null` leaves the key to the editor. `down` is 1, and up is -1. `drawn` says whether the
     * embed whose line ends at `at` shows something that can be selected.
     */
    static target(
        state: EditorState,
        down: 1 | -1,
        drawn: (embed: EmbedLine, at: number) => boolean = () => true,
    ): SelectionRange | null {
        const { main, ranges } = state.selection;
        if (ranges.length > 1) return null;
        const selected = EmbedSelection.at(state);
        const leaving = selected?.block === true;
        if (!leaving && !main.empty) return null;
        const line = state.doc.lineAt(main.head);
        const number = line.number + down;
        if (number < 1 || number > state.doc.lines) {
            // There is no line to go to: the selection ends at the edge of the note.
            return leaving ? EditorSelection.cursor(down > 0 ? line.to : line.from) : null;
        }
        const next = state.doc.line(number);
        const embed = EmbedLine.parse(next.text);
        if (embed && !EmbedBlocks.inCode(state, next.from)) {
            if (drawn(embed, next.to)) return EditorSelection.range(next.from, next.to);
            // With nothing to select, the cursor goes into the line, where its text shows.
            return EditorSelection.cursor(down > 0 ? next.from : next.to);
        }
        return leaving ? EditorSelection.cursor(down > 0 ? next.from : next.to) : null;
    }
}
