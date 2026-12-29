import { writable, type Readable } from "svelte/store";
import { AppStore } from "../../../js/app/services/AppStore";
import type { NoteWidthValue } from "./NoteWidthValue";

/** How wide all notes on this computer are. Every open note follows it. */
export class NoteWidth {
    static readonly USUAL = 900;
    static readonly LEAST = 560;
    static readonly MOST = 1600;
    static readonly STEP = 20;

    private static readonly KEY = "note_width";
    private static readonly shown = writable<NoteWidthValue>({
        choice: "fill",
        px: NoteWidth.USUAL,
    });
    // What is chosen while the store is read wins over what the read gives.
    private static changes = 0;

    static readonly value: Readable<NoteWidthValue> = { subscribe: NoteWidth.shown.subscribe };

    static async kept(): Promise<NoteWidthValue> {
        const before = NoteWidth.changes;
        const store = await AppStore.load();
        const found = NoteWidth.fit(await store.get<unknown>(NoteWidth.KEY));
        if (NoteWidth.changes === before) NoteWidth.shown.set(found);
        return found;
    }

    // Changes the open notes, and saves nothing.
    static show(value: NoteWidthValue): void {
        NoteWidth.changes++;
        NoteWidth.shown.set(value);
    }

    static async keep(value: NoteWidthValue): Promise<void> {
        NoteWidth.show(value);
        const store = await AppStore.load();
        await store.set(NoteWidth.KEY, value);
        await store.save();
    }

    // A saved value that is damaged gives the usual one, and one out of range the nearest edge.
    private static fit(kept: unknown): NoteWidthValue {
        const { choice, px } = (kept ?? {}) as Partial<Record<keyof NoteWidthValue, unknown>>;
        const wanted = typeof px === "number" && Number.isFinite(px) ? px : NoteWidth.USUAL;
        return {
            choice: choice === "fixed" ? "fixed" : "fill",
            px: Math.round(Math.max(NoteWidth.LEAST, Math.min(NoteWidth.MOST, wanted))),
        };
    }
}
