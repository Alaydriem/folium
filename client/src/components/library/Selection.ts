import { writable, type Readable, type Writable } from "svelte/store";
import type { TreeEntry } from "../../js/bindings";

/** The cards of one library that are picked, by path. It holds no card that is not shown. */
export class Selection {
    private readonly store: Writable<ReadonlySet<string>> = writable(new Set());
    public readonly picked: Readable<ReadonlySet<string>> = { subscribe: this.store.subscribe };
    // The card that was picked or dropped last, where a row of them starts.
    private last: string | null = null;

    toggle(path: string): void {
        this.last = path;
        this.store.update((picked) => {
            const next = new Set(picked);
            if (!next.delete(path)) next.add(path);
            return next;
        });
    }

    // A row of cards starts here, though this one is not picked.
    start(path: string): void {
        this.last = path;
    }

    drop(paths: Iterable<string>): void {
        this.store.update((picked) => {
            const next = new Set(picked);
            for (const path of paths) next.delete(path);
            return next;
        });
    }

    // Picks every card from the last one to this one.
    extend(shown: string[], path: string): void {
        const from = this.last === null ? -1 : shown.indexOf(this.last);
        const to = shown.indexOf(path);
        if (from < 0 || to < 0) {
            this.last = path;
            this.store.update((picked) => new Set(picked).add(path));
            return;
        }
        const row = shown.slice(Math.min(from, to), Math.max(from, to) + 1);
        this.store.update((picked) => new Set([...picked, ...row]));
    }

    all(shown: string[]): void {
        this.store.set(new Set(shown));
    }

    keep(shown: string[]): void {
        const there = new Set(shown);
        this.store.update((picked) => {
            const next = new Set([...picked].filter((path) => there.has(path)));
            return next.size === picked.size ? picked : next;
        });
    }

    clear(): void {
        this.last = null;
        this.store.set(new Set());
    }

    // Without the entries that are inside another one, which goes with that one.
    static outermost(entries: TreeEntry[]): TreeEntry[] {
        return entries.filter(
            (entry) => !entries.some((other) => entry.path.startsWith(`${other.path}/`)),
        );
    }
}
