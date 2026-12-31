import { get, writable, type Readable, type Writable } from "svelte/store";
import type { TreeEntry } from "../../bindings/TreeEntry";
import { FolderCut } from "./FolderCut";
import type { FolderRow } from "./FolderRow";

/**
 * The hidden folders that the list of files shows for now, until Folium closes. Which folders are
 * hidden is in the look of the notebook.
 */
export class HiddenFolders {
    private readonly revealedStore: Writable<Record<string, ReadonlySet<string>>> = writable({});
    public readonly revealed: Readable<Record<string, ReadonlySet<string>>> = {
        subscribe: this.revealedStore.subscribe,
    };

    reveal(repoId: string, paths: Iterable<string>): void {
        this.keep(repoId, new Set([...this.of(repoId), ...paths]));
    }

    conceal(repoId: string, paths: Iterable<string>): void {
        const gone = new Set(paths);
        this.keep(repoId, new Set([...this.of(repoId)].filter((path) => !gone.has(path))));
    }

    // Shows the path and each folder above it.
    revealTo(repoId: string, path: string): void {
        const parts = path.split("/");
        this.reveal(
            repoId,
            parts.map((_, at) => parts.slice(0, at + 1).join("/")),
        );
    }

    rename(repoId: string, from: string, to: string): void {
        const moved = [...this.of(repoId)].map((path) =>
            path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path,
        );
        this.keep(repoId, new Set(moved));
    }

    // The entries of one folder that show, with the hidden folders after the other folders.
    static arrange(
        list: TreeEntry[],
        hidden: ReadonlySet<string>,
        revealed: ReadonlySet<string>,
    ): TreeEntry[] {
        const isHidden = ({ kind, path }: TreeEntry) => kind === "Folder" && hidden.has(path);
        if (!list.some(isHidden)) return list;
        const folders = list.filter((entry) => entry.kind === "Folder");
        return [
            ...folders.filter((entry) => !isHidden(entry)),
            ...folders.filter((entry) => isHidden(entry) && revealed.has(entry.path)),
            ...list.filter((entry) => entry.kind !== "Folder"),
        ];
    }

    // Puts one row under the subfolders of each open folder that has hidden ones.
    static rows(
        rows: FolderRow[],
        entries: TreeEntry[],
        hidden: ReadonlySet<string>,
        revealed: ReadonlySet<string>,
    ): FolderRow[] {
        const waiting = new Map<string, string[]>();
        for (const { path, kind } of entries) {
            if (kind !== "Folder" || !hidden.has(path)) continue;
            const parent = FolderCut.parent(path);
            waiting.set(parent, [...(waiting.get(parent) ?? []), path]);
        }
        if (waiting.size === 0) return rows;
        const out: FolderRow[] = [];
        // The open folders that the rows are in now, the outermost first.
        const inside = [{ folder: "", depth: 0 }];
        const put = () => {
            const { folder, depth } = inside.at(-1)!;
            const all = waiting.get(folder);
            if (!all) return;
            waiting.delete(folder);
            const concealed = all.filter((path) => !revealed.has(path));
            const shown = concealed.length === 0;
            out.push({ hidden: shown ? all : concealed, folder, depth, shown });
        };
        for (const row of rows) {
            const path = "line" in row ? row.line.entry.path : `${row.folder}/`;
            while (inside.length > 1 && !path.startsWith(`${inside.at(-1)!.folder}/`)) {
                put();
                inside.pop();
            }
            if (!("line" in row) || row.line.entry.kind !== "Folder") put();
            out.push(row);
            if ("line" in row && row.line.open) {
                inside.push({ folder: path, depth: row.line.depth + 1 });
            }
        }
        while (inside.length > 0) {
            put();
            inside.pop();
        }
        return out;
    }

    private of(repoId: string): ReadonlySet<string> {
        return get(this.revealedStore)[repoId] ?? new Set();
    }

    private keep(repoId: string, paths: ReadonlySet<string>): void {
        this.revealedStore.update((all) => ({ ...all, [repoId]: paths }));
    }
}
