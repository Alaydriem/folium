import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { Api } from "../services/Api";

/**
 * Says that a changed note was left, so that its version is made at once. It holds the notes of one
 * window: two screens can show the same note.
 */
export class NoteLeave {
    private static readonly ofApi = new WeakMap<Api, NoteLeave>();

    // The changes of each note that was changed, and how many of them were said.
    private readonly changes = new Map<string, { made: number; told: number }>();
    // The note that each screen shows now.
    private readonly screens = new Map<object, string>();

    constructor(private readonly api: Pick<Api, "noteLeft">) {}

    // One for the window: a screen of a note and one of code can show the same file.
    static of(api: Api): NoteLeave {
        let leave = NoteLeave.ofApi.get(api);
        if (!leave) NoteLeave.ofApi.set(api, (leave = new NoteLeave(api)));
        return leave;
    }

    changed(repoId: string, path: string): void {
        const key = NoteLeave.key(repoId, path);
        const note = this.changes.get(key) ?? { made: 0, told: 0 };
        note.made += 1;
        this.changes.set(key, note);
    }

    /** `screen` shows the note until the returned function is called. */
    shows(screen: object, repoId: string, path: string): () => void {
        this.screens.set(screen, NoteLeave.key(repoId, path));
        return () => void this.screens.delete(screen);
    }

    /** Whether another screen than this one shows the note. */
    elsewhere(screen: object, repoId: string, path: string): boolean {
        return this.shownElsewhere(screen, NoteLeave.key(repoId, path));
    }

    moved(repoId: string, from: string, to: string): void {
        const note = this.changes.get(NoteLeave.key(repoId, from));
        if (!note || from === to) return;
        this.changes.delete(NoteLeave.key(repoId, from));
        this.changes.set(NoteLeave.key(repoId, to), note);
    }

    /**
     * Saves the note, then says that it was left, when it changed since the last time. A note that
     * another screen still shows is not left, unless the whole window is hidden. A save that fails
     * says nothing. It never rejects.
     */
    async leave(
        screen: object,
        repoId: string,
        path: string,
        save: () => Promise<void>,
        windowHidden = false,
    ): Promise<void> {
        const key = NoteLeave.key(repoId, path);
        const note = this.changes.get(key);
        if (!note || note.made === note.told) return;
        const made = note.made;
        try {
            await save();
        } catch {
            // The note shows that it was not saved.
            return;
        }
        if (!windowHidden && this.shownElsewhere(screen, key)) return;
        // Another leave of the same change said it in the meantime.
        if (note.told >= made) return;
        note.told = made;
        try {
            await this.api.noteLeft(repoId);
        } catch (error) {
            await warn("a left note was not told", { repo_id: repoId, error: String(error) });
        }
    }

    private shownElsewhere(screen: object, key: string): boolean {
        return [...this.screens].some(([other, shown]) => other !== screen && shown === key);
    }

    private static key(repoId: string, path: string): string {
        return `${repoId}\n${path}`;
    }
}
