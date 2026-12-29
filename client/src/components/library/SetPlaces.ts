import { writable, type Readable, type Writable } from "svelte/store";

/** Where the person was on the page of each set, and what the library searched for. */
export class SetPlaces {
    private static readonly scrolls = new Map<string, number>();
    private static readonly queryStore: Writable<Record<string, string>> = writable({});
    static readonly queries: Readable<Record<string, string>> = {
        subscribe: SetPlaces.queryStore.subscribe,
    };

    static key(repoId: string, path: string): string {
        return `${repoId}\n${path}`;
    }

    // A set that is opened from the library starts at its top.
    static open(repoId: string, path: string, query: string): void {
        const key = SetPlaces.key(repoId, path);
        SetPlaces.scrolls.delete(key);
        SetPlaces.queryStore.update((all) => ({ ...all, [key]: query }));
    }

    static keep(key: string, scroll: number): void {
        SetPlaces.scrolls.set(key, scroll);
    }

    static scroll(key: string): number | undefined {
        return SetPlaces.scrolls.get(key);
    }
}
