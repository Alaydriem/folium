import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { GlyphName } from "../../../components/look/parts/GlyphName";

/** One button of the format tools. */
export interface FormatTool {
    label: string;
    glyph: GlyphName;
    // Its key, after Ctrl or Cmd.
    key: string;
    can: (state: EditorState) => boolean;
    // Only for a tool that is on or off.
    active?: (state: EditorState) => boolean;
    run: (view: EditorView) => boolean;
}
