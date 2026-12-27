import { PlainText } from "./PlainText";

/** The first line of a note, where it is a heading of level 1. */
export class NoteHeading {
    private static readonly FIRST = /^\uFEFF? {0,3}#[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;

    static repeats(text: string, title: string): boolean {
        const heading = NoteHeading.#of(text);
        return heading?.trim().toLowerCase() === title.trim().toLowerCase();
    }

    // The heading as a reader sees it, or `null` when the first line is none.
    static name(text: string): string | null {
        return PlainText.of(NoteHeading.#of(text) ?? "").trim() || null;
    }

    static #of(text: string): string | undefined {
        const end = text.indexOf("\n");
        const line = (end < 0 ? text : text.slice(0, end)).replace(/\r$/, "");
        return NoteHeading.FIRST.exec(line)?.[1];
    }
}
