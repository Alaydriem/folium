import { RelativeAge } from "../../../components/look/parts/RelativeAge";
import type { NoteDates } from "../../bindings";
import { NoteDetails } from "./NoteDetails";

/** The dates of a note in words. Null stands for dates that are not read yet. */
export class NoteDatesText {
    private static readonly RECENT = 7 * 86_400_000;
    private static readonly UNKNOWN = "Not known";

    static created(dates: NoteDates | null | "failed", now: Date): string {
        if (dates === null) return "";
        if (dates === "failed") return NoteDatesText.UNKNOWN;
        if (dates.created_ms !== null) return NoteDetails.day(dates.created_ms, now);
        return dates.committed ? NoteDatesText.UNKNOWN : "No version yet";
    }

    static updated(dates: NoteDates | null | "failed", now: Date): string {
        if (dates === null) return "";
        if (dates === "failed") return NoteDatesText.UNKNOWN;
        const recent = now.getTime() - dates.updated_ms < NoteDatesText.RECENT;
        return recent
            ? RelativeAge.ago(dates.updated_ms, now.getTime())
            : NoteDetails.day(dates.updated_ms, now);
    }

    static full(ms: number): string {
        return new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short" }).format(
            ms,
        );
    }
}
