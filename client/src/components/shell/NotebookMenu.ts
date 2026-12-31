import { get } from "svelte/store";
import { FileActions } from "../../js/app/FileActions";
import { OutsideActions } from "../../js/app/files/OutsideActions";
import { MENU_DIVIDER, type MenuEntry } from "../../js/app/overlay/Menu";
import { NotebookChoice } from "./NotebookChoice";
import type { SettingsPart } from "./SettingsPart";
import type { ShellServices } from "./ShellServices";
import { TabState } from "./TabState";

// What a notebook of the sidebar can be asked to do.
export class NotebookMenu {
    private readonly actions: FileActions;
    private readonly outside: OutsideActions;

    // `made` hears of the notebook that a folder or a file was added to.
    constructor(
        private readonly services: ShellServices,
        private readonly made?: (repoId: string) => void,
    ) {
        this.actions = new FileActions(services);
        this.outside = new OutsideActions(services);
    }

    entries(repoId: string): MenuEntry[] {
        const { shown, repos } = this.services;
        const isShown = shown.isShown(repoId);
        const sync = get(repos.sync)[repoId];
        const repo = get(repos.repos).find((one) => one.id === repoId);
        const there = !!repo && !repo.missing;
        const more = this.more(repoId, there, !!repo?.settings.sync_on);
        const alone: MenuEntry = {
            label: "Show only this one",
            icon: "eye",
            pick: () => void this.only(repoId),
        };
        const eye: MenuEntry = {
            label: isShown ? "Hide" : "Show",
            icon: isShown ? "eye-off" : "eye",
            pick: () => void shown.toggle(repoId),
        };
        // A hidden notebook is most likely asked to show.
        const entries: MenuEntry[] = isShown ? [alone, eye] : [eye, alone];
        if (there) {
            entries.push({
                label: "New note",
                icon: "plus",
                pick: () => void this.newNote(repoId),
            });
        }
        // A notebook with no address has nothing to sync with yet.
        const local = sync?.kind === "Idle" && sync.local;
        entries.push(
            local
                ? {
                      label: "Set up sync",
                      icon: "sync",
                      pick: () => void this.services.setUpSync(repoId),
                  }
                : {
                      label: "Sync now",
                      icon: "sync",
                      disabled: !sync || sync.kind === "Off" || get(repos.paused),
                      pick: () => void this.actions.syncNow(repoId),
                  },
            ...this.actions.syncOff(),
            {
                label: "Color and icon",
                icon: "palette",
                pick: () => void this.settings(repoId, "color"),
            },
            {
                label: "Notebook settings",
                icon: "settings",
                glyph: "sliders",
                pick: () => void this.settings(repoId),
            },
        );
        return more.length ? [...entries, MENU_DIVIDER, ...more] : entries;
    }

    // What the "+" above the notebooks offers.
    add(): MenuEntry[] {
        const target = this.noteTarget();
        return [
            {
                label: "New note",
                icon: "note",
                disabled: !target,
                pick: () => target && void this.newNote(target),
            },
            {
                label: "Add a notebook",
                icon: "plus",
                pick: () => void this.services.openSettings(null, "notebooks"),
            },
        ];
    }

    // The notebook of the open note, else the one that NotebookChoice picks.
    noteTarget(): string | null {
        const { tabs, repos, shown, opened } = this.services;
        const target = TabState.target(tabs.activeTab());
        const all = get(repos.repos);
        if (
            target?.kind === "note" &&
            all.some((one) => one.id === target.repoId && !one.missing)
        ) {
            return target.repoId;
        }
        return NotebookChoice.of(all, get(repos.current), get(shown.shown), get(opened.open));
    }

    newNote(repoId: string): Promise<void> {
        return this.actions.newNote(repoId, "");
    }

    private more(repoId: string, there: boolean, syncs: boolean): MenuEntry[] {
        const { platform } = this.services;
        const entries: MenuEntry[] = [];
        if (there) {
            entries.push(
                {
                    label: "New folder",
                    icon: "folder",
                    pick: () => void this.opening(repoId, this.actions.newFolder(repoId, "")),
                },
                {
                    label: "Add files...",
                    icon: "plus",
                    pick: () => void this.opening(repoId, this.actions.addFiles(repoId, null)),
                },
            );
            if (!platform.mobile) {
                entries.push({
                    label: platform.mac ? "Show in Finder" : "Show in Explorer",
                    icon: "folder-open",
                    pick: () => void this.outside.reveal(repoId, null),
                });
            }
        }
        if (syncs) {
            entries.push({
                label: "Sync history",
                icon: "clock",
                pick: () => void this.actions.history(repoId),
            });
        }
        return entries;
    }

    // What is made or added is seen in the tree of its notebook.
    private async opening(repoId: string, action: Promise<void>): Promise<void> {
        // The tree is read again only when something was made or added.
        const before = get(this.services.tree.trees)[repoId]?.entries;
        await action;
        const changed = get(this.services.tree.trees)[repoId]?.entries !== before;
        if (!changed) return;
        await this.services.opened.toggle(repoId, true);
        this.made?.(repoId);
    }

    private async only(repoId: string): Promise<void> {
        await this.services.repos.select(repoId);
        await this.services.shown.only(repoId);
    }

    private async settings(repoId: string, part?: SettingsPart): Promise<void> {
        await this.services.repos.select(repoId);
        await this.services.openSettings(repoId, part);
    }
}
