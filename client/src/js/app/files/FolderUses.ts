import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get } from "svelte/store";
import { AppStore } from "../services/AppStore";
import type { TreeManager } from "../TreeManager";

/** The folders that files were moved to last, for each notebook. "" is the top of the notebook. */
export class FolderUses {
    private static readonly KEY = "move-folders";
    private static readonly COUNT = 5;

    private folders: Record<string, string[]> = {};
    // Every change waits for the one before it, and the first one for what the store holds.
    private writes: Promise<unknown>;

    constructor(private readonly tree: TreeManager) {
        this.writes = this.restore();
        tree.onRenamed((repoId, from, to) => () => this.renamed(repoId, from, to));
    }

    // Newest first, without the folders that are gone from the files that were read.
    last(repoId: string): string[] {
        const kept = this.folders[repoId] ?? [];
        const tree = get(this.tree.trees)[repoId];
        if (!tree || tree.failed) return [...kept];
        const there = new Set(
            tree.entries.filter((entry) => entry.kind === "Folder").map((entry) => entry.path),
        );
        return kept.filter((folder) => folder === "" || there.has(folder));
    }

    // As `last`, and not before the store was read.
    async kept(repoId: string): Promise<string[]> {
        await this.writes;
        return this.last(repoId);
    }

    used(repoId: string, folder: string): Promise<void> {
        return this.change(repoId, (kept) => [folder, ...kept.filter((one) => one !== folder)]);
    }

    // Called when a rename has ended, also when it failed, so the files say what happened.
    private renamed(repoId: string, from: string, to: string): void {
        const paths = get(this.tree.trees)[repoId]?.paths;
        if (!paths?.has(to) || paths.has(from)) return;
        void this.change(repoId, (kept) =>
            kept.map((folder) =>
                folder === from || folder.startsWith(`${from}/`)
                    ? to + folder.slice(from.length)
                    : folder,
            ),
        );
    }

    private change(repoId: string, next: (kept: string[]) => string[]): Promise<void> {
        const done = this.writes.then(async () => {
            const kept = this.folders[repoId] ?? [];
            const folders = [...new Set(next(kept))].slice(0, FolderUses.COUNT);
            if (folders.join("\n") === kept.join("\n")) return;
            this.folders = { ...this.folders, [repoId]: folders };
            try {
                const store = await AppStore.load();
                await store.set(FolderUses.KEY, this.folders);
                await store.save();
            } catch {
                await warn("the folders used last were not saved", { repo_id: repoId });
            }
        });
        this.writes = done;
        return done;
    }

    private async restore(): Promise<void> {
        try {
            const store = await AppStore.load();
            const kept = await store.get<Record<string, string[]>>(FolderUses.KEY);
            if (kept) this.folders = kept;
        } catch {
            await warn("the folders used last were not read");
        }
    }
}
