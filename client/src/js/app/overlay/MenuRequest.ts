import type { Lift } from "./Lift";
import type { MenuAbout } from "./MenuAbout";
import type { MenuEntry } from "./MenuEntry";
import type { Overlays } from "./Overlays";

export interface MenuRequest extends MenuAbout {
    title: string;
    // A function is asked when the menu opens.
    entries: MenuEntry[] | (() => MenuEntry[]);
    overlays: Overlays;
    // With it the menu opens when the finger leaves, so that a move can drag the row.
    lift?: Lift;
}
