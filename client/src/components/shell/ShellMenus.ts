import type { MenuEntry } from "../../js/app/overlay/Menu";
import type { TabManager } from "../../js/app/TabManager";
import type { TreeManager } from "../../js/app/TreeManager";
import type { TreeEntry } from "../../js/bindings/TreeEntry";
import { TargetKinds } from "./TargetKinds";

/** The menus of the sidebar rows. */
export class ShellMenus {
    constructor(
        private readonly tabs: TabManager,
        private readonly tree: TreeManager,
    ) {}

    entry(repoId: string, entry: TreeEntry, open: boolean): MenuEntry[] {
        if (entry.kind === "Folder") {
            return [
                {
                    label: open ? "Close folder" : "Open folder",
                    icon: open ? "folder" : "folder-open",
                    pick: () => this.tree.toggle(repoId, entry.path),
                },
            ];
        }
        const kind = TargetKinds.of(entry.kind);
        if (!kind) return [];
        const target = { kind, repoId, path: entry.path };
        return [
            { label: "Open", icon: "note", pick: () => void this.tabs.open(target) },
            {
                label: "Open in new tab",
                icon: "tab",
                pick: () => void this.tabs.open(target, { newTab: true }),
            },
        ];
    }
}
