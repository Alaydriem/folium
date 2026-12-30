import type { EditorState } from "@codemirror/state";

/** What the format tools show. */
export interface FormatBarView {
    state: EditorState;
    shown: boolean;
    // All of the selection is in one block of code, where the floating bar stays away.
    code: boolean;
    // The text was selected with a finger, so handles hang under it.
    touch: boolean;
}
