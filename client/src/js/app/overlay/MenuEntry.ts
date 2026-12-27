import type { MenuItem } from "./MenuItem";
import type { MenuSection } from "./MenuSection";

// A divider between groups of items.
export const MENU_DIVIDER = "-" as const;

export type MenuEntry = MenuItem | MenuSection | typeof MENU_DIVIDER;
