import type { IconName } from "../../../components/look/parts/IconName";

export interface MenuAbout {
    // The line under the title of a sheet.
    detail?: string;
    // The icon beside the title of a sheet.
    kind?: IconName;
    // The menu stands under what opened it, not at the pointer.
    below?: boolean;
    // Called when this menu closes or another one replaces it.
    onclose?: () => void;
}
