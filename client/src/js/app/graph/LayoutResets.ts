import { writable, type Readable, type Writable } from "svelte/store";

/** The reset of the graph that shows, for a button that stands outside of its page. */
export class LayoutResets {
    // One for the window, as the head of a phone is not inside the page.
    static readonly shared = new LayoutResets();

    // Null while no graph shows that can be reset.
    readonly offered: Readable<(() => void) | null>;

    #offered: Writable<(() => void) | null> = writable(null);

    constructor() {
        this.offered = { subscribe: this.#offered.subscribe };
    }

    // The result takes the offer back, unless a later one stands there.
    offer(reset: () => void): () => void {
        this.#offered.set(reset);
        return () => this.#offered.update((now) => (now === reset ? null : now));
    }
}
