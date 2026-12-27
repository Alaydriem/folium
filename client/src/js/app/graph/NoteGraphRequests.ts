import { writable, type Readable, type Writable } from "svelte/store";

/** The notes that have their graph beside them. */
export class NoteGraphRequests {
    // One for the window, so that a menu can open the graph of a note that is not on screen.
    static readonly shared = new NoteGraphRequests();

    readonly open: Readable<ReadonlySet<string>>;

    #open: Writable<ReadonlySet<string>> = writable(new Set<string>());

    constructor() {
        this.open = { subscribe: this.#open.subscribe };
    }

    static key(repoId: string, path: string): string {
        return `${repoId}\n${path}`;
    }

    toggle(repoId: string, path: string): void {
        this.#change(repoId, path, (open, key) => !open.delete(key) && open.add(key));
    }

    show(repoId: string, path: string): void {
        this.#change(repoId, path, (open, key) => open.add(key));
    }

    close(repoId: string, path: string): void {
        this.#change(repoId, path, (open, key) => open.delete(key));
    }

    #change(repoId: string, path: string, apply: (open: Set<string>, key: string) => void): void {
        this.#open.update((before) => {
            const open = new Set(before);
            apply(open, NoteGraphRequests.key(repoId, path));
            return open;
        });
    }
}
