import type { MenuSize } from "../overlay/MenuSize";
import type { Box } from "./Box";

/** Where the floating bar goes: beside the selected words and never over them. */
export class FormatBarPlace {
    static readonly GAP = 8;
    // The handles of a selection made with a finger hang this far under it.
    static readonly HANDLES = 24;

    /** The place of the bar, or null when the selection is out of sight. */
    static at(
        selection: Box,
        bar: MenuSize,
        room: Box,
        touch: boolean,
    ): { top: number; left: number } | null {
        if (selection.bottom <= room.top || selection.top >= room.bottom) return null;
        const { GAP, HANDLES } = FormatBarPlace;
        const above = selection.top - GAP - bar.height;
        const below = selection.bottom + (touch ? HANDLES : GAP);
        const lowest = room.bottom - GAP - bar.height;
        const fitsAbove = above >= room.top;
        const fitsBelow = below <= lowest;
        let top = above;
        if (touch ? fitsBelow : !fitsAbove && fitsBelow) top = below;
        // Words over the whole height leave no free place.
        else if (!fitsAbove) top = lowest;
        const middle = (selection.left + selection.right - bar.width) / 2;
        const right = room.right - GAP - bar.width;
        return { top, left: Math.max(room.left + GAP, Math.min(middle, right)) };
    }

    /** True when a menu of the bar opens up, so that it does not lie over the words either. */
    static up(top: number, bar: MenuSize, selection: Box, room: Box, menu: number): boolean {
        const over = top - menu >= room.top;
        const under = top + bar.height + menu <= room.bottom;
        return over && (top < selection.top || !under);
    }
}
