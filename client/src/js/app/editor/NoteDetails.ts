import type { NoteHeadingLine } from "./NoteHeadingLine";
import { NoteHeading } from "./NoteHeading";
import { PlainText } from "./PlainText";

/** The details of a note that are worked out from it. Nothing of this is written in the note. */
export class NoteDetails {
    // The year shows only when it is not this year.
    static day(changedMs: number, now: Date): string {
        const changed = new Date(changedMs);
        return new Intl.DateTimeFormat("en-GB", {
            day: "numeric",
            month: "long",
            year: changed.getFullYear() === now.getFullYear() ? undefined : "numeric",
        }).format(changed);
    }

    // A first heading that only says the title again is left out.
    static headings(text: string, title: string): NoteHeadingLine[] {
        const found: NoteHeadingLine[] = [];
        let fence: string | null = null;
        const lines = text.split("\n");
        for (let at = NoteHeading.repeats(text, title) ? 1 : 0; at < lines.length; at += 1) {
            const mark = /^ {0,3}(`{3,}|~{3,})/.exec(lines[at])?.[1];
            if (mark) {
                if (fence === null) fence = mark;
                else if (mark.startsWith(fence)) fence = null;
                continue;
            }
            if (fence !== null) continue;
            const [, marks, name] =
                /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?\s*$/.exec(lines[at]) ?? [];
            if (name) {
                found.push({ name, label: PlainText.of(name), level: marks.length, line: at + 1 });
            }
        }
        return found;
    }
}
