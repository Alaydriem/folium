import type { LookColor } from "../../../js/bindings/LookColor";
import type { GlyphName } from "../parts/GlyphName";

// The icons and colors that a folder can have, in the order of the picker.
export class IconChoices {
    static readonly icons: GlyphName[] = [
        "folder",
        "plant",
        "water",
        "sun",
        "tool",
        "book",
        "star",
        "people",
        "place",
        "language",
        "palette",
        "repo",
        "graph",
        "clock",
        "calendar",
        "inbox",
        "note",
        "image",
    ];

    static readonly colors: Record<LookColor, string> = {
        Leaf: "var(--color-leaf)",
        Sun: "var(--color-sun)",
        Water: "var(--color-water)",
        Clay: "var(--color-clay)",
        Plum: "var(--color-plum)",
    };
}
