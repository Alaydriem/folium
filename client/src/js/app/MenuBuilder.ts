import { get } from "svelte/store";
import type { MenuTargetKind } from "../../components/search/MenuTargetKind";
import type { ShellServices } from "../../components/shell/ShellServices";
import { TabState } from "../../components/shell/TabState";
import type { TreeEntry } from "../bindings";
import { FileActions } from "./FileActions";
import { MENU_DIVIDER, type MenuEntry, type MenuItem } from "./overlay/Menu";

/**
 * The right-click menus of files, folders, repos and tabs. The menus of selected text and of a
 * link are in the editor, and the menu of a note in the graph is in the graph.
 */
export class MenuBuilder {
    private readonly actions: FileActions;

    constructor(private readonly services: ShellServices) {
        this.actions = new FileActions(services);
    }

    entry(repoId: string, entry: TreeEntry): MenuEntry[] {
        const kind = entry.kind === "Folder" ? "folder" : entry.kind === "Note" ? "note" : "file";
        return this.for({ kind, repoId, entry });
    }

    for(target: MenuTargetKind): MenuEntry[] {
        switch (target.kind) {
            case "note":
                return this.note(target.repoId, target.entry);
            case "folder":
                return this.folder(target.repoId, target.entry);
            case "file":
                return this.file(target.repoId, target.entry);
            case "repo":
                return this.repo(target.repoId);
            case "tab":
                return this.tab(target.tabId);
        }
    }

    // The keys that the menus name, for a row that has the focus. True when one was taken.
    key(event: KeyboardEvent, repoId: string, entry: TreeEntry): boolean {
        const command = this.services.platform.mac ? event.metaKey : event.ctrlKey;
        const name = event.key.length === 1 ? event.key.toLowerCase() : event.key;
        if (event.altKey || event.shiftKey) return false;
        let action: (() => Promise<void>) | null = null;
        if (!command && name === "F2") action = () => this.actions.rename(repoId, entry);
        else if (!command && name === "Delete") {
            action = () => this.actions.delete(repoId, entry);
        } else if (command && name === "d" && entry.kind === "Note") {
            action = () => this.actions.duplicate(repoId, entry);
        } else if (command && name === "n" && entry.kind === "Folder") {
            action = () => this.actions.newNote(repoId, entry.path);
        }
        if (!action) return false;
        event.preventDefault();
        void action();
        return true;
    }

    private get command(): string {
        return this.services.platform.mac ? "Cmd" : "Ctrl";
    }

    private note(repoId: string, entry: TreeEntry): MenuEntry[] {
        return [
            this.newTab(repoId, entry),
            this.pin(repoId, entry),
            this.rename(repoId, entry),
            this.copyLink(repoId, entry),
            {
                label: "Choose a cover",
                icon: "image",
                pick: () => void this.actions.chooseCover(repoId, entry.path),
            },
            {
                label: "Show in graph",
                icon: "graph",
                pick: () => void this.actions.showInGraph(repoId, entry.path),
            },
            this.moveTo(repoId, entry),
            {
                label: "Duplicate",
                icon: "copy",
                hint: `${this.command} D`,
                pick: () => void this.actions.duplicate(repoId, entry),
            },
            {
                label: "Sync history",
                icon: "clock",
                pick: () => void this.actions.history(repoId),
            },
            ...this.reveal(repoId, entry.path),
            MENU_DIVIDER,
            this.remove(repoId, entry),
        ];
    }

    private folder(repoId: string, entry: TreeEntry): MenuEntry[] {
        return [
            {
                label: "New note",
                icon: "note",
                hint: `${this.command} N`,
                pick: () => void this.actions.newNote(repoId, entry.path),
            },
            {
                label: "New folder",
                icon: "folder",
                pick: () => void this.actions.newFolder(repoId, entry.path),
            },
            this.addFiles(repoId, entry.path),
            {
                label: "Icon and color",
                icon: "settings",
                glyph: "palette",
                pick: () => this.actions.chooseLook(repoId, entry.path),
            },
            {
                label: "Search in this folder",
                icon: "search",
                pick: () => this.actions.searchIn(entry.path),
            },
            MENU_DIVIDER,
            ...this.map(repoId, entry.path),
            {
                label: "Leave out of the graph",
                icon: "eye-off",
                pick: () => void this.actions.leaveOut(repoId, entry.path),
            },
            this.rename(repoId, entry),
            this.moveTo(repoId, entry),
            ...this.reveal(repoId, entry.path),
            MENU_DIVIDER,
            this.remove(repoId, entry),
        ];
    }

    private map(repoId: string, folder: string): MenuEntry[] {
        if (!this.services.graphFolders.has(repoId, folder)) return [];
        return [
            {
                label: "Show on map",
                icon: "graph",
                pick: () => void this.actions.showOnMap(repoId, folder),
            },
        ];
    }

    // An artifact, a picture or a PDF file. Only a page opens in a browser.
    private file(repoId: string, entry: TreeEntry): MenuEntry[] {
        const page: MenuEntry[] =
            entry.kind === "Artifact"
                ? [
                      {
                          label: "Open in browser",
                          icon: "window",
                          pick: () => void this.actions.openInBrowser(repoId, entry.path),
                      },
                  ]
                : [];
        return [
            this.newTab(repoId, entry),
            this.pin(repoId, entry),
            ...page,
            this.copyLink(repoId, entry),
            MENU_DIVIDER,
            this.rename(repoId, entry),
            this.moveTo(repoId, entry),
            ...this.reveal(repoId, entry.path),
            MENU_DIVIDER,
            this.remove(repoId, entry),
        ];
    }

    private repo(repoId: string): MenuEntry[] {
        const repo = get(this.services.repos.repos).find((one) => one.id === repoId);
        if (!repo) return [];
        const sync = get(this.services.repos.sync)[repoId];
        return [
            {
                label: "Sync now",
                icon: "sync",
                disabled: !sync || sync.kind === "Off",
                pick: () => void this.actions.syncNow(repoId),
            },
            {
                label: "Sync history",
                icon: "clock",
                pick: () => void this.actions.history(repoId),
            },
            ...(repo.missing ? [] : [this.addFiles(repoId, null)]),
            { label: "Repo settings", icon: "settings", pick: () => void this.actions.settings() },
            ...(repo.missing ? [] : this.reveal(repoId, null)),
            MENU_DIVIDER,
            {
                label: "Remove from Folium",
                icon: "close",
                danger: true,
                pick: () => void this.actions.removeRepo(repoId, repo.name),
            },
        ];
    }

    private tab(tabId: string): MenuEntry[] {
        const tabs = get(this.services.tabs.state).tabs;
        const shown = tabs.find((tab) => tab.id === tabId);
        const target = TabState.target(shown);
        const pinned = shown?.pinned === true;
        return [
            {
                label: "Close",
                icon: "close",
                hint: `${this.command} W`,
                disabled: pinned,
                pick: () => void this.actions.closeTab(tabId),
            },
            {
                label: "Close the others",
                icon: "tab",
                disabled: !tabs.some((tab) => tab.id !== tabId && !tab.pinned),
                pick: () => void this.actions.closeOthers(tabId),
            },
            MENU_DIVIDER,
            {
                label: pinned ? "Unpin" : "Pin",
                icon: "pin",
                pick: () => void this.actions.pinTab(tabId, !pinned),
            },
            {
                label: "Show in sidebar",
                icon: "folder",
                disabled: !target?.path,
                pick: () => void this.actions.showInSidebar(tabId),
            },
        ];
    }

    private pin(repoId: string, entry: TreeEntry): MenuItem {
        const pinned = this.services.looks.isPinned(repoId, entry.path);
        return {
            label: pinned ? "Unpin" : "Pin",
            icon: "pin",
            pick: () => void this.actions.setPin(repoId, entry.path, !pinned),
        };
    }

    private addFiles(repoId: string, folder: string | null): MenuItem {
        return {
            label: "Add files...",
            icon: "plus",
            pick: () => void this.actions.addFiles(repoId, folder),
        };
    }

    private newTab(repoId: string, entry: TreeEntry): MenuItem {
        return {
            label: "Open in a new tab",
            icon: "tab",
            hint: `${this.command} Enter`,
            pick: () => void this.actions.open(repoId, entry),
        };
    }

    private copyLink(repoId: string, entry: TreeEntry): MenuItem {
        return {
            label: "Copy link",
            icon: "link",
            pick: () => void this.actions.copyLink(repoId, entry),
        };
    }

    private rename(repoId: string, entry: TreeEntry): MenuItem {
        return {
            label: "Rename",
            icon: "pencil",
            hint: "F2",
            pick: () => void this.actions.rename(repoId, entry),
        };
    }

    // The folders of the repo, without the one that holds the entry and those inside it.
    private moveTo(repoId: string, entry: TreeEntry): MenuItem {
        const parent = entry.path.slice(0, Math.max(0, entry.path.lastIndexOf("/")));
        const folders = (get(this.services.tree.trees)[repoId]?.entries ?? [])
            .filter((one) => one.kind === "Folder")
            .map((one) => one.path)
            .filter((path) => path !== entry.path && !path.startsWith(`${entry.path}/`));
        const submenu: MenuEntry[] = ["", ...folders]
            .filter((folder) => folder !== parent)
            .map((folder) => ({
                label: folder || "Top of the repo",
                icon: "folder" as const,
                pick: () => void this.actions.move(repoId, entry.path, folder || null),
            }));
        return { label: "Move to", icon: "folder", submenu, disabled: submenu.length === 0 };
    }

    // A phone has no window of files to show.
    private reveal(repoId: string, path: string | null): MenuEntry[] {
        if (this.services.platform.mobile) return [];
        return [
            {
                label: this.services.platform.mac ? "Show in Finder" : "Show in Explorer",
                icon: "folder-open",
                pick: () => void this.actions.reveal(repoId, path),
            },
        ];
    }

    private remove(repoId: string, entry: TreeEntry): MenuItem {
        return {
            label: "Delete",
            icon: "trash",
            hint: "Del",
            danger: true,
            pick: () => void this.actions.delete(repoId, entry),
        };
    }
}
