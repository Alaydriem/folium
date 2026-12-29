import type { MenuItem } from "./Menu";
import type { MenuAbout } from "./MenuAbout";
import type { MenuEntry } from "./MenuEntry";

export type { MenuAbout } from "./MenuAbout";

export interface MenuState extends MenuAbout {
    id: number;
    title: string;
    entries: MenuEntry[];
    // Pointer position inside the host.
    point: { x: number; y: number };
    // Set for a menu that stands under what opened it: where that ends, inside the host.
    under?: { left: number; top: number };
    sheet: boolean;
    // The open submenu items, outermost first.
    trail: MenuItem[];
}
