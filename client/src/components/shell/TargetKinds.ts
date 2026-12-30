import type { EntryKind } from "../../js/bindings/EntryKind";
import type { TabKind } from "./TabKind";

export class TargetKinds {
    // Null for a file that has no screen in Folium.
    static of(kind: EntryKind): TabKind | null {
        switch (kind) {
            case "Note":
                return "note";
            case "Artifact":
                return "artifact";
            case "Image":
                return "image";
            case "Text":
                return "code";
            default:
                return null;
        }
    }
}
