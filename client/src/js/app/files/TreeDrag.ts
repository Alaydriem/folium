import type { EntryKind, TreeEntry } from "../../bindings";

/** The row of the file list that is dragged. A page cannot read the data of a drag before its drop. */
export class TreeDrag {
    static readonly shared = new TreeDrag();
    // The type of the data of such a drag.
    static readonly TYPE = "application/x-folium-path";

    #current: { repoId: string; path: string; kind: EntryKind } | null = null;

    get current(): { repoId: string; path: string; kind: EntryKind } | null {
        return this.#current;
    }

    /** The row that this drag is about, if it is one. */
    in(data: DataTransfer | null): { repoId: string; path: string; kind: EntryKind } | null {
        return Array.from(data?.types ?? []).includes(TreeDrag.TYPE) ? this.#current : null;
    }

    start(repoId: string, entry: TreeEntry): void {
        this.#current = { repoId, path: entry.path, kind: entry.kind };
    }

    end(): void {
        this.#current = null;
    }
}
