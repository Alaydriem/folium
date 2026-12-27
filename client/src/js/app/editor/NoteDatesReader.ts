import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { writable, type Readable, type Writable } from "svelte/store";
import type { NoteDates } from "../../bindings";
import type { Api } from "../services/Api";

/** The dates of the note that is open. An answer for an earlier note is dropped. */
export class NoteDatesReader {
    readonly dates: Readable<NoteDates | null | "failed">;

    #dates: Writable<NoteDates | null | "failed"> = writable(null);
    #note = "";
    #turn = 0;

    constructor(private readonly api: Api) {
        this.dates = { subscribe: this.#dates.subscribe };
    }

    async read(repoId: string, path: string): Promise<void> {
        const note = `${repoId}\n${path}`;
        // The dates of the same note stay in sight until the new ones are there.
        if (note !== this.#note) this.#dates.set(null);
        this.#note = note;
        this.#turn += 1;
        const turn = this.#turn;
        try {
            const found = await this.api.noteDates(repoId, path);
            if (turn === this.#turn) this.#dates.set(found);
        } catch {
            if (turn !== this.#turn) return;
            this.#dates.set("failed");
            await warn("the dates of a note were not read", { repo_id: repoId });
        }
    }
}
