import type { EntryKind } from "../../../js/bindings/EntryKind";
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

    // A note or an artifact is shown by its name alone.
    static label(name: string): string {
        return name.replace(/(.)\.(md|html?)$/i, "$1");
    }
}
