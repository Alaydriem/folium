import type { GlyphName } from "../../../components/look/parts/GlyphName";
import type { IconName } from "../../../components/look/parts/IconName";
import type { MenuEntry } from "./MenuEntry";

export interface MenuItem {
    label: string;
    icon: IconName;
    // An icon of the look that the names above do not have.
    glyph?: GlyphName;
    // Shown right-aligned in the popover: a shortcut or a qualifier.
    hint?: string;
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
