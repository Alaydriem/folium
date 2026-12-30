import type { EntryKind } from "../../../js/bindings/EntryKind";
import type { GlyphName } from "./GlyphName";
import type { IconName } from "./IconName";

export class EntryLook {
    static icon(kind: EntryKind, open = false): IconName {
        switch (kind) {
            case "Folder":
                return open ? "folder-open" : "folder";
            case "Artifact":
                return "artifact";
            case "Image":
                return "image";
            default:
                return "note";
        }
    }

    // The sign of a text file. Plain text and logs are lists to read, the rest is code.
    static sign(name: string): GlyphName {
        return /\.(txt|log)$/i.test(name) ? "list" : "angles";
    }

    // A note or an artifact is shown by its name alone.
    static label(name: string): string {
        return name.replace(/(.)\.(md|html?)$/i, "$1");
    }
}
