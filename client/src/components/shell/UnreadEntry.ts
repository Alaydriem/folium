import type { EntryKind } from "../../js/bindings/EntryKind";
import type { TreeEntry } from "../../js/bindings/TreeEntry";
import { TextEndings } from "../../js/app/files/TextEndings";

/** The entry of a file whose notebook is not read, made from its path alone. */
export class UnreadEntry {
    private static readonly IMAGES = ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"];

    static of(path: string): TreeEntry {
        const name = path.slice(path.lastIndexOf("/") + 1);
        const ending = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
        const kind: EntryKind =
            ending === "md" || ending === "markdown"
                ? "Note"
                : ending === "html" || ending === "htm"
                  ? "Artifact"
                  : ending === "pdf"
                    ? "Pdf"
                    : UnreadEntry.IMAGES.includes(ending)
                      ? "Image"
                      : TextEndings.holds(name)
                        ? "Text"
                        : "Other";
        return { path, name, kind, modified_ms: 0, note_count: 0, ignored: false };
    }
}
