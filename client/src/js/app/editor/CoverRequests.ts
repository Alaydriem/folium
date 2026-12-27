import { writable, type Readable, type Writable } from "svelte/store";

/** A wish to choose the cover of a note, from a menu that is not the note itself. */
export class CoverRequests {
    // One for the window, so that a menu can ask for a note that is not on screen yet.
    static readonly shared = new CoverRequests();

    readonly asked: Readable<string | null>;

    #asked: Writable<string | null> = writable(null);

    constructor() {
        this.asked = { subscribe: this.#asked.subscribe };
    }

    static key(repoId: string, path: string): string {
        return `${repoId}\n${path}`;
    }

    ask(repoId: string, path: string): void {
        this.#asked.set(CoverRequests.key(repoId, path));
    }

    done(): void {
        this.#asked.set(null);
    }
}
