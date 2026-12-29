import { get } from "svelte/store";
import type { TreeManager } from "../TreeManager";

/**
 * Opens a closed folder that a drag rests on, and closes it again when the drag goes elsewhere
 * without a drop.
 */
export class FolderWait {
    static readonly DELAY = 700;

    private on: string | null = null;
    private timer: ReturnType<typeof setTimeout> | undefined;
    // The folders that this drag opened, outer ones first.
    private opened: string[] = [];

    constructor(
        private readonly tree: TreeManager,
        private readonly repoId: string,
    ) {}

    // The folder under the pointer. A folder inside an opened one keeps that one open.
    over(folder: string | null): void {
        this.closeOff(folder);
        if (folder === this.on) return;
        this.on = folder;
        clearTimeout(this.timer);
        if (folder === null || this.isOpen(folder)) return;
        this.timer = setTimeout(() => this.open(folder), FolderWait.DELAY);
    }

    // The folder that took a drop, and the ones above it, stay open.
    drop(folder: string | null): void {
        clearTimeout(this.timer);
        this.closeOff(folder);
        this.opened = [];
        this.on = null;
    }

    stop(): void {
        this.drop(null);
    }

    private open(folder: string): void {
        // A sync can take the folder away during the wait.
        if (this.isOpen(folder) || !get(this.tree.trees)[this.repoId]?.paths.has(folder)) return;
        this.tree.toggle(this.repoId, folder, true);
        this.opened.push(folder);
    }

    private isOpen(folder: string): boolean {
        return !!get(this.tree.openFolders)[this.repoId]?.includes(folder);
    }

    // Closes what this drag opened and is not on the way to `folder`, inner ones first.
    private closeOff(folder: string | null): void {
        for (const path of [...this.opened].reverse()) {
            if (folder === path || folder?.startsWith(`${path}/`)) continue;
            this.tree.toggle(this.repoId, path, false);
            this.opened = this.opened.filter((other) => other !== path);
        }
    }
}
