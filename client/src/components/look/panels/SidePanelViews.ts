import type { GlyphName } from "../parts/GlyphName";
import type { SidePanelView } from "./SidePanelView";

// The views in their order, with their names and icons.
export class SidePanelViews {
    static readonly all: { id: SidePanelView; label: string; glyph: GlyphName }[] = [
        { id: "files", label: "Files", glyph: "files" },
        { id: "artifacts", label: "Artifacts", glyph: "artifact" },
        { id: "graph", label: "Graph", glyph: "graph" },
        { id: "inbox", label: "Inbox", glyph: "inbox" },
    ];
}
