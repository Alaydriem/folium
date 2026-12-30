import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get, writable, type Readable, type Writable } from "svelte/store";
import type { TreeEntry } from "../../bindings/TreeEntry";
import { AppStore } from "../services/AppStore";
import { FolderCut } from "./FolderCut";
import type { FolderRow } from "./FolderRow";

/**
 * The folders that show the files which Folium cannot open, kept for this device. The top of a
 * notebook is the folder "".
 */
export class OtherFiles {
    private static readonly KEY = "other-files-shown";

    private readonly shownStore: Writable<Record<string, string[]>> = writable({});
    public readonly folders: Readable<Record<string, string[]>> = {
        subscribe: this.shownStore.subscribe,
    };

    private writes: Promise<unknown> = Promise.resolve();

    // A choice that was made before the store was read stays.
    async restore(): Promise<void> {
        const store = await AppStore.load();
        const kept = await store.get<Record<string, string[]>>(OtherFiles.KEY);
        if (kept) this.shownStore.update((all) => ({ ...kept, ...all }));
    }

    shown(repoId: string, folder: string): boolean {
        return get(this.shownStore)[repoId]?.includes(folder) ?? false;
    }

    toggle(repoId: string, folder: string): void {
        const folders = get(this.shownStore)[repoId] ?? [];
        this.keep(
            repoId,
            this.shown(repoId, folder)
                ? folders.filter((one) => one !== folder)
                : [...folders, folder],
        );
    }

    // A folder that is renamed or moved still shows its files.
    rename(repoId: string, from: string, to: string): void {
        const folders = get(this.shownStore)[repoId] ?? [];
        const moved = folders.map((folder) =>
            folder === from || folder.startsWith(`${from}/`)
                ? to + folder.slice(from.length)
                : folder,
        );
        if (moved.some((folder, at) => folder !== folders[at])) this.keep(repoId, moved);
    }

    // Settles when the choices are in the store.
    async saved(): Promise<void> {
        await this.writes;
    }

    // Puts one row under the files of each open folder that has files which Folium cannot open.
    static rows(rows: FolderRow[], entries: TreeEntry[], shown: Iterable<string>): FolderRow[] {
        const counts = new Map<string, number>();
        for (const { path, kind } of entries) {
            if (kind !== "Other") continue;
            const folder = FolderCut.parent(path);
            counts.set(folder, (counts.get(folder) ?? 0) + 1);
        }
        if (counts.size === 0) return rows;
        const showing = new Set(shown);
        const out: FolderRow[] = [];
        // The open folders that the rows are in now, the outermost first.
        const inside = [{ folder: "", depth: 0 }];
        const close = () => {
            const { folder, depth } = inside.pop()!;
            const others = counts.get(folder);
            if (others) out.push({ others, folder, depth, shown: showing.has(folder) });
        };
        for (const row of rows) {
            const path = "line" in row ? row.line.entry.path : `${row.folder}/`;
            while (inside.length > 1 && !path.startsWith(`${inside.at(-1)!.folder}/`)) close();
            out.push(row);
            if ("line" in row && row.line.open) {
                inside.push({ folder: path, depth: row.line.depth + 1 });
            }
        }
        while (inside.length > 0) close();
        return out;
    }

    private keep(repoId: string, folders: string[]): void {
        this.shownStore.update((all) => ({ ...all, [repoId]: folders }));
        this.writes = this.writes.then(async () => {
            try {
                const store = await AppStore.load();
                await store.set(OtherFiles.KEY, get(this.shownStore));
                await store.save();
            } catch (error) {
                await warn("the shown files were not saved", { error: String(error) });
            }
        });
    }
}
