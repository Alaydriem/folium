import type { OverlayStore } from "./OverlayStore";
import type { PanelRequest } from "./PanelRequest";

/** A modal surface for content of the caller. It fills a narrow window. */
export class Panel {
    #store: OverlayStore;

    constructor(store: OverlayStore) {
        this.#store = store;
    }

    open(request: PanelRequest): void {
        this.#store.openPanel({ ...request, id: this.#store.nextId(), sheet: this.#store.narrow });
    }

    close(): void {
        this.#store.closePanel();
    }
}
