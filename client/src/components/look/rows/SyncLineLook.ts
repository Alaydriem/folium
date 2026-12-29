import type { GlyphName } from "../parts/GlyphName";
import type { SyncLineState } from "./SyncLineState";

// What the sync line shows for each state: the icon, its color and the words.
export class SyncLineLook {
    static readonly all: Record<SyncLineState, { glyph: GlyphName; color: string; text: string }> =
        {
            done: { glyph: "synced", color: "var(--color-leaf)", text: "Synced just now" },
            busy: { glyph: "sync", color: "var(--color-water)", text: "Syncing" },
            off: { glyph: "sync", color: "var(--color-quiet)", text: "Sync is off" },
            offline: { glyph: "offline", color: "var(--color-quiet)", text: "Waiting for network" },
            question: { glyph: "alert", color: "var(--color-sun)", text: "Needs your answer" },
        };
}
