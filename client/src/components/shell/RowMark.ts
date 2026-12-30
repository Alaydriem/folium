import type { LookColor, LookIcon } from "../../js/bindings";
import type { EntryKind } from "../../js/bindings/EntryKind";
import { IconChoices } from "../look/panels/IconChoices";
import { EntryLook } from "../look/parts/EntryLook";
import type { GlyphName } from "../look/parts/GlyphName";

// The icon of a row of the side panel, and its color.
export class RowMark {
    constructor(
        readonly glyph: GlyphName,
        readonly color: string,
    ) {}

    static folder(look: { icon: LookIcon | null; color: LookColor | null }): RowMark {
        return new RowMark(look.icon ?? "folder", RowMark.tone(look.color));
    }

    // A file in the list. A note has no icon, and is null.
    static file(kind: EntryKind, name = ""): RowMark | null {
        if (kind === "Note") return null;
        const tone = kind === "Other" ? "var(--color-quiet)" : "var(--color-soft)";
        return new RowMark(RowMark.kind(kind, name), tone);
    }

    // A pinned file: a note takes the icon of its folder, and each takes the color of it.
    static pinned(
        kind: EntryKind,
        look: { icon: LookIcon | null; color: LookColor | null },
        name = "",
    ): RowMark {
        const glyph = kind === "Note" ? (look.icon ?? "note") : RowMark.kind(kind, name);
        return new RowMark(glyph, RowMark.tone(look.color));
    }

    private static kind(kind: EntryKind, name: string): GlyphName {
        if (kind === "Text") return EntryLook.sign(name);
        if (kind === "Artifact") return "artifact";
        return kind === "Image" ? "image" : "page";
    }

    private static tone(color: LookColor | null): string {
        return color ? IconChoices.colors[color] : "var(--color-soft)";
    }
}
