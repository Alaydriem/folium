import { MenuBuilder } from "../../js/app/MenuBuilder";
import { Menu, type MenuEntry } from "../../js/app/overlay/Menu";
import type { TreeEntry } from "../../js/bindings/TreeEntry";
import type { ShellServices } from "../shell/ShellServices";

/** The menus of a phone: there are no tabs and no keys to name. */
export class PhoneMenus {
    private static readonly LEFT_OUT = [
        "Open in a new tab",
        "Open beside",
        "End split",
        "Duplicate",
    ];

    constructor(private readonly services: ShellServices) {}

    static trim(entries: MenuEntry[]): MenuEntry[] {
        return entries
            .filter((entry) => !Menu.isItem(entry) || !PhoneMenus.LEFT_OUT.includes(entry.label))
            .map((entry) => (Menu.isItem(entry) ? { ...entry, hint: undefined } : entry));
    }

    entry(repoId: string, entry: TreeEntry): MenuEntry[] {
        return PhoneMenus.trim(new MenuBuilder(this.services).entry(repoId, entry));
    }
}
