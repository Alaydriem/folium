import { writable, type Readable, type Writable } from "svelte/store";
import type { EntryKind, TreeEntry } from "../../bindings";
import type { DragView } from "./DragView";

/** The row of the file list that is dragged. A page cannot read the data of a drag before its drop. */
export class TreeDrag {
    static readonly shared = new TreeDrag();
    // The type of the data of such a drag.
    static readonly TYPE = "application/x-folium-path";

    readonly view: Readable<DragView | null>;

    #view: Writable<DragView | null> = writable(null);
    #put = new Set<(x: number, y: number) => boolean>();
    #current: { repoId: string; path: string; kind: EntryKind } | null = null;
    #entry: TreeEntry | null = null;
    #count = 1;
    #to: string | null | undefined;
    #pointer: DragView["pointer"] = "mouse";

    constructor() {
        this.view = { subscribe: this.#view.subscribe };
    }

    get current(): { repoId: string; path: string; kind: EntryKind } | null {
        return this.#current;
    }

    /** The folder that was named last. It stays when the view is hidden, for the drop. */
    get to(): string | null | undefined {
        return this.#to;
    }

    /** The row that this drag is about, if it is one. */
    in(data: DataTransfer | null): { repoId: string; path: string; kind: EntryKind } | null {
        return Array.from(data?.types ?? []).includes(TreeDrag.TYPE) ? this.#current : null;
    }

    start(
        repoId: string,
        entry: TreeEntry,
        pointer: DragView["pointer"] = "mouse",
        count = 1,
    ): void {
        this.end();
        this.#count = count;
        this.#pointer = pointer;
        this.#current = { repoId, path: entry.path, kind: entry.kind };
        this.#entry = entry;
    }

    /** Says where the pointer is and which folder would take the row there. */
    at(x: number, y: number, to: string | null | undefined, over?: DragView["over"]): void {
        if (!this.#current || !this.#entry) return;
        this.#to = to;
        const { repoId } = this.#current;
        const pointer = this.#pointer;
        const count = this.#count;
        this.#view.set({ repoId, entry: this.#entry, count, to, x, y, pointer, over });
    }

    /** The pointer left the window. The drag goes on. */
    away(): void {
        this.#view.set(null);
    }

    /** Hears where a finger lets go of the row. True from a listener says that it took it. */
    onPut(listener: (x: number, y: number) => boolean): () => void {
        this.#put.add(listener);
        return () => void this.#put.delete(listener);
    }

    /** True when something beside the lists took the row that a finger let go of. */
    put(x: number, y: number): boolean {
        return [...this.#put].some((listener) => listener(x, y));
    }

    end(): void {
        this.#current = null;
        this.#entry = null;
        this.#to = undefined;
        this.#view.set(null);
    }
}
