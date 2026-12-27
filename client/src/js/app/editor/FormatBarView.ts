import type { EditorState } from "@codemirror/state";

/** What the format tools show. */
export interface FormatBarView {
    state: EditorState;
    shown: boolean;
    // The text was selected with a finger, so handles hang under it.
    touch: boolean;
}
