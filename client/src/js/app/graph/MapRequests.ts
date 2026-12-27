import { writable, type Readable, type Writable } from "svelte/store";
import type { MapRequest } from "./MapRequest";

/** The folder that a menu asked the map to show, until a graph page takes it. */
export class MapRequests {
    // One for the window, so that a menu can ask a page that is not open yet.
    static readonly shared = new MapRequests();

    readonly asked: Readable<MapRequest | null>;

    #asked: Writable<MapRequest | null> = writable(null);

    constructor() {
        this.asked = { subscribe: this.#asked.subscribe };
    }

    ask(repoId: string, folder: string): void {
        this.#asked.set({ repoId, folder });
    }

    done(): void {
        this.#asked.set(null);
    }
}
