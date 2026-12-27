import { TabLook } from "../shell/TabLook";

/** The line of a card that says which notes use the file. */
export class UsedIn {
    static of(notes: string[]): string {
        if (notes.length === 0) return "Not used in a note";
        const first = `Used in ${TabLook.name(notes[0])}`;
        return notes.length === 1 ? first : `${first} and ${notes.length - 1} more`;
    }
}
