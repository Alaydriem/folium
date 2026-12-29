import { NoteDetails } from "../../../js/app/editor/NoteDetails";

export class RelativeAge {
    private static readonly MINUTE = 60_000;
    private static readonly HOUR = 3_600_000;
    private static readonly DAY = 86_400_000;

    // For a row of a list: how long ago today, else yesterday or the day.
    static short(thenMs: number, now: Date): string {
        const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        if (thenMs >= day.getTime()) {
            return RelativeAge.ago(thenMs, now.getTime()).replace(" ago", "");
        }
        day.setDate(day.getDate() - 1);
        return thenMs >= day.getTime() ? "Yesterday" : NoteDetails.day(thenMs, now);
    }

    static ago(thenMs: number, nowMs: number): string {
        const age = Math.max(0, nowMs - thenMs);
        if (age < RelativeAge.MINUTE) return "just now";
        if (age < RelativeAge.HOUR) return `${Math.floor(age / RelativeAge.MINUTE)} min ago`;
        if (age < RelativeAge.DAY) return `${Math.floor(age / RelativeAge.HOUR)} h ago`;
        const days = Math.floor(age / RelativeAge.DAY);
        return days === 1 ? "1 day ago" : `${days} days ago`;
    }
}
