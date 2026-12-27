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
    sheet: boolean;
    // The open submenu items, outermost first.
    trail: MenuItem[];
}
