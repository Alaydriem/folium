import type { EditorState } from "@codemirror/state";
import type { ChosenCell } from "./ChosenCell";

/** What the format tools show. */
export interface FormatBarView {
    state: EditorState;
    shown: boolean;
    // All of the selection is in one block of code, where the floating bar stays away.
    code: boolean;
    // The text was selected with a finger, so handles hang under it.
    touch: boolean;
    // Set when the words are in a cell of a table, which the selection of the note does not hold.
    cell: ChosenCell | null;
}
