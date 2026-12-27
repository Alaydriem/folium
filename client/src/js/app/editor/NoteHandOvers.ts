import type { NoteHandOver } from "./NoteHandOver";

/** The notes that go from the screen of the old name to the screen of the new one. */
export class NoteHandOvers {
    #left = new Map<string, NoteHandOver>();

    leave(repoId: string, note: NoteHandOver): void {
        this.#left.set(`${repoId}\n${note.document.path}`, note);
    }

    take(repoId: string, path: string): NoteHandOver | null {
        const key = `${repoId}\n${path}`;
        const note = this.#left.get(key) ?? null;
        this.#left.delete(key);
        return note;
    }
}
