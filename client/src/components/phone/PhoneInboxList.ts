import { NoteDetails } from "../../js/app/editor/NoteDetails";
import { NoteHeading } from "../../js/app/editor/NoteHeading";
import { SentenceText } from "../../js/app/graph/SentenceText";
import type { TreeEntry } from "../../js/bindings/TreeEntry";
import type { PhoneInboxGroup } from "./PhoneInboxGroup";

/** How the inbox of a phone shows its notes. */
export class PhoneInboxList {
    // A wiki link, with the words that show for it in the group.
    private static readonly LINK = /!?\[\[(?:[^\[\]|]*[|/])?([^\[\]|/]+)\]\]/g;

    private static readonly LABELS = ["Today", "Yesterday", "Earlier"] as const;

    // The notes of the folder and below it, by day, newest first.
    static groups(entries: TreeEntry[], folder: string, now: Date): PhoneInboxGroup[] {
        const notes = entries
            .filter((entry) => entry.kind === "Note" && entry.path.startsWith(`${folder}/`))
            .sort((a, b) => b.modified_ms - a.modified_ms);
        return PhoneInboxList.LABELS.map((label) => ({
            label,
            entries: notes.filter((note) => PhoneInboxList.day(note.modified_ms, now) === label),
        })).filter((group) => group.entries.length > 0);
    }

    // The hour for today and yesterday, the day for what is older.
    static time(changedMs: number, now: Date): string {
        if (PhoneInboxList.day(changedMs, now) === "Earlier") {
            return NoteDetails.day(changedMs, now);
        }
        return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" })
            .format(new Date(changedMs))
            .replace(":", ".");
    }

    static excerpt(text: string, title: string): string {
        const lines = text.split(/\r?\n/);
        const from = NoteHeading.repeats(text, title) ? 1 : 0;
        for (const line of lines.slice(from)) {
            const words = SentenceText.clean(line);
            if (words) return words.replace(PhoneInboxList.LINK, "$1");
        }
        return "";
    }

    private static day(changedMs: number, now: Date): PhoneInboxGroup["label"] {
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        if (changedMs >= start.getTime()) return "Today";
        start.setDate(start.getDate() - 1);
        return changedMs >= start.getTime() ? "Yesterday" : "Earlier";
    }
}
