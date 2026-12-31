import { get } from "svelte/store";
import { LibraryFolders } from "../../components/library/LibraryFolders";
import type { MenuTargetKind } from "../../components/search/MenuTargetKind";
import type { ShellServices } from "../../components/shell/ShellServices";
import { TabState } from "../../components/shell/TabState";
import type { TreeEntry } from "../bindings";
import { FileActions } from "./FileActions";
import { MoveRequests } from "./files/MoveRequests";
import { OutsideActions } from "./files/OutsideActions";
import { OutsideFile } from "./outside/OutsideFile";
import { TabManager } from "./TabManager";
import { Menu, MENU_DIVIDER, type MenuEntry, type MenuItem } from "./overlay/Menu";

/**
 * The right-click menus of files, folders, repos and tabs. The menus of selected text and of a
 * link are in the editor, and the menu of a note in the graph is in the graph.
 */
export class MenuBuilder {
    private static readonly OPEN_FOLDER = "Open its folder";

    private readonly actions: FileActions;
    private readonly outside: OutsideActions;

    constructor(private readonly services: ShellServices) {
        this.actions = new FileActions(services);
        this.outside = new OutsideActions(services);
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
        // All else needs a notebook.
        if (OutsideFile.is(repoId)) return this.openWith(repoId, entry);
        return [
            this.newTab(repoId, entry),
            this.openBeside(repoId, entry),
            this.pin(repoId, entry),
            this.rename(repoId, entry),
            this.copyLink(repoId, entry),
            this.copyOutsideLink(repoId, entry),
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
                label: "History",
                icon: "clock",
                pick: () => void this.actions.versions(repoId, entry.path),
            },
            ...this.openWith(repoId, entry),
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
            this.hide(repoId, entry.path),
            ...this.asSet(repoId, entry),
            {
                label: "Search in this folder",
                icon: "search",
                pick: () => this.actions.searchIn(repoId, entry.path),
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

    private hide(repoId: string, folder: string): MenuItem {
        const hidden = this.services.looks.isFolderHidden(repoId, folder);
        return {
            label: hidden ? "Show in the list" : "Hide from the list",
            icon: hidden ? "eye" : "eye-off",
            pick: () => void this.actions.setHidden(repoId, folder, !hidden),
        };
    }

    // Not for the top of the repo, and not for the folders of attached pictures.
    private asSet(repoId: string, entry: TreeEntry): MenuEntry[] {
        const folder = entry.path;
        if (!folder || folder.split("/").includes(LibraryFolders.ATTACHMENTS)) return [];
        const marked = this.services.looks.setOf(repoId, folder) !== null;
        return [
            {
                label: marked ? "Show the files one by one" : "Show as one artifact",
                icon: "library",
                pick: () => void this.actions.markSet(repoId, folder, !marked),
            },
            // A marked folder is one artifact, so it has a link.
            ...(marked ? [this.copyOutsideLink(repoId, entry)] : []),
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

    // An artifact, a picture, a text file or a PDF file. Only a page opens in a browser.
    private file(repoId: string, entry: TreeEntry): MenuEntry[] {
        const page: MenuEntry[] =
            entry.kind === "Artifact"
                ? [
                      {
                          label: "Open in browser",
                          icon: "window",
                          pick: () => void this.outside.openInBrowser(repoId, entry.path),
                      },
                  ]
                : [];
        // A file that Folium cannot show has nothing to open.
        const newTab =
            entry.kind === "Other"
                ? []
                : [this.newTab(repoId, entry), this.openBeside(repoId, entry)];
        const outside = entry.kind === "Other" ? [] : [this.copyOutsideLink(repoId, entry)];
        return [
            ...this.openHere(repoId, entry),
            ...newTab,
            this.pin(repoId, entry),
            ...page,
            this.copyLink(repoId, entry),
            ...outside,
            MENU_DIVIDER,
            this.rename(repoId, entry),
            this.moveTo(repoId, entry),
            ...this.openFolder(repoId, entry.path),
            ...this.openWith(repoId, entry),
            ...this.reveal(repoId, entry.path),
            MENU_DIVIDER,
            this.remove(repoId, entry),
        ];
    }

    // A press on a page shows the page, so its text has a line of its own.
    private openHere(repoId: string, entry: TreeEntry): MenuItem[] {
        const open = (kind: "artifact" | "code") => () =>
            void this.services.tabs.open({ kind, repoId, path: entry.path });
        if (entry.kind === "Text") return [{ label: "Open", icon: "note", pick: open("code") }];
        if (entry.kind !== "Artifact") return [];
        return [
            { label: "Open", icon: "artifact", pick: open("artifact") },
            { label: "Edit code", icon: "pencil", pick: open("code") },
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
                disabled: !sync || sync.kind === "Off" || get(this.services.repos.paused),
                pick: () => void this.actions.syncNow(repoId),
            },
            ...this.actions.syncOff(),
            {
                label: "Sync history",
                icon: "clock",
                pick: () => void this.actions.history(repoId),
            },
            ...(repo.missing ? [] : [this.addFiles(repoId, null)]),
            {
                label: "Notebook settings",
                icon: "settings",
                pick: () => void this.actions.settings(repoId),
            },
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

    private split(tabId: string): MenuItem[] {
        const state = get(this.services.tabs.state);
        const { split } = state;
        const beside: MenuItem = {
            label: "Open beside",
            icon: "sidebar",
            glyph: "split",
            disabled:
                !TabManager.canStandBeside(state, tabId) ||
                TabManager.shownIds(state).includes(tabId),
            pick: () => void this.services.tabs.besideTab(tabId),
        };
        if (split?.left !== tabId && split?.right !== tabId) return [beside];
        const end: MenuItem = {
            label: "End split",
            icon: "close",
            pick: () => void this.services.tabs.endSplit(),
        };
        return [beside, end];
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
            ...this.split(tabId),
            {
                label: pinned ? "Unpin" : "Pin",
                icon: "pin",
                pick: () => void this.actions.pinTab(tabId, !pinned),
            },
            {
                label: "Show in sidebar",
                icon: "folder",
                disabled: !target?.path || OutsideFile.is(target.repoId),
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

    private openBeside(repoId: string, entry: TreeEntry): MenuItem {
        return {
            label: "Open beside",
            icon: "sidebar",
            glyph: "split",
            pick: () => void this.actions.openBeside(repoId, entry),
        };
    }

    private copyLink(repoId: string, entry: TreeEntry): MenuItem {
        return {
            label: "Copy link",
            icon: "link",
            pick: () => void this.actions.copyLink(repoId, entry),
        };
    }

    private copyOutsideLink(repoId: string, entry: TreeEntry): MenuItem {
        return {
            label: "Copy link for other apps",
            icon: "link",
            pick: () => void this.actions.copyOutsideLink(repoId, entry),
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

    // The menus of Files itself have no line that leads to Files.
    static inFiles(entries: MenuEntry[]): MenuEntry[] {
        return entries.filter(
            (entry) => !Menu.isItem(entry) || entry.label !== MenuBuilder.OPEN_FOLDER,
        );
    }

    // The window that opens finds the folder.
    private moveTo(repoId: string, entry: TreeEntry): MenuItem {
        return {
            label: "Move to...",
            icon: "folder",
            pick: () => MoveRequests.shared.ask({ repoId, entries: [entry] }),
        };
    }

    // The folder of the attached files of a note is not listed in Files.
    openFolder(repoId: string, path: string): MenuEntry[] {
        if (path.split("/").includes(LibraryFolders.ATTACHMENTS)) return [];
        return [
            {
                label: MenuBuilder.OPEN_FOLDER,
                icon: "files",
                pick: () => void this.actions.openFolder(repoId, path),
            },
        ];
    }

    // Only where the system has a window, or a folder, to choose a program from.
    private openWith(repoId: string, entry: TreeEntry): MenuEntry[] {
        if (!this.services.platform.openWith) return [];
        return [
            {
                label: "Open with...",
                icon: "window",
                pick: () => void this.outside.openWith(repoId, entry),
            },
        ];
    }

    // A phone has no window of files to show.
    private reveal(repoId: string, path: string | null): MenuEntry[] {
        if (this.services.platform.mobile) return [];
        return [
            {
                label: this.services.platform.mac ? "Show in Finder" : "Show in Explorer",
                icon: "folder-open",
                pick: () => void this.outside.reveal(repoId, path),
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
