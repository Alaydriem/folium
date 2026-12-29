import { get, writable, type Readable, type Writable } from "svelte/store";
import type { MoveRequest } from "./MoveRequest";

/** The wish to move files, which the window "Move to..." shows until a folder is chosen. */
export class MoveRequests {
    // One for the window, so that any menu can ask for it.
    static readonly shared = new MoveRequests();

    readonly open: Readable<MoveRequest | null>;

    #open: Writable<MoveRequest | null> = writable(null);

    constructor() {
        this.open = { subscribe: this.#open.subscribe };
    }

    // A request that still waits for a folder is closed, so that each one hears its end.
    ask(request: MoveRequest): void {
        const before = get(this.#open);
        if (before) this.close(before);
        this.#open.set(request);
    }

    // For a folder that was chosen. False when the request is closed already. Who takes it
    // calls `done` after the move.
    take(request: MoveRequest): boolean {
        if (get(this.#open) !== request) return false;
        this.#open.set(null);
        return true;
    }

    close(request: MoveRequest): void {
        if (this.take(request)) request.done?.(false);
    }
}
