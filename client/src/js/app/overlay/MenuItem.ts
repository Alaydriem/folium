import type { GlyphName } from "../../../components/look/parts/GlyphName";
import type { IconName } from "../../../components/look/parts/IconName";
import type { MenuEntry } from "./MenuEntry";

export interface MenuItem {
    // Names the line of a menu whose lines can change while it is open. No two lines of one
    // menu have the same.
    key?: string;
    label: string;
    // What a screen reader hears, where that is more than the label.
    spoken?: string;
    icon: IconName;
    // An icon of the look that the names above do not have.
    glyph?: GlyphName;
    // Shown right-aligned in the popover: a shortcut or a qualifier.
    hint?: string;
    // The steps that the item stands in under its parent, in a menu that is a tree.
    depth?: number;
    // Shown at the right of an item of a tree: how much it holds.
    count?: number;
    // Set on an item that can be ticked.
    on?: boolean;
    // Red. The menu always places it last.
    danger?: boolean;
    disabled?: boolean;
    // A list that opens from this item.
    submenu?: MenuEntry[];
    value?: unknown;
    pick?: (item: MenuItem) => void;
}
