import { writable, type Readable, type Writable } from "svelte/store";
import type { TabFinger } from "./TabFinger";

/** The tab that is dragged. The page has to know of it before the pointer reaches it. */
export class TabDrag {
    static readonly shared = new TabDrag();
    // The type of the data of such a drag.
    static readonly TYPE = "application/x-folium-tab";

    // The id of the tab, or null when no tab is dragged.
    readonly tab: Readable<string | null>;
    // Where a finger has the tab. A mouse gives drag events instead.
    readonly finger: Readable<TabFinger | null>;

    #tab: Writable<string | null> = writable(null);
    #finger: Writable<TabFinger | null> = writable(null);

    constructor() {
        this.tab = { subscribe: this.#tab.subscribe };
        this.finger = { subscribe: this.#finger.subscribe };
    }

    start(tabId: string): void {
        this.#tab.set(tabId);
    }

    carry(x: number, y: number): void {
        this.#finger.set({ x, y, down: false });
    }

    // The finger lets go of the tab. What lies under it hears this before the call returns.
    put(x: number, y: number): void {
        this.#finger.set({ x, y, down: true });
    }

    end(): void {
        this.#tab.set(null);
        this.#finger.set(null);
    }
}
