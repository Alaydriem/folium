export class SyncTime {
    private static readonly MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

    // The time of day, with the date when that is not today. Empty when no time is known.
    static at(thenMs: number, nowMs: number): string {
        if (thenMs <= 0) return "";
        const then = new Date(thenMs);
        const hour = then.getHours() % 12 || 12;
        const minute = String(then.getMinutes()).padStart(2, "0");
        const time = `${hour}:${minute} ${then.getHours() < 12 ? "am" : "pm"}`;
        const now = new Date(nowMs);
        if (then.toDateString() === now.toDateString()) return time;
        const year = then.getFullYear() === now.getFullYear() ? "" : ` ${then.getFullYear()}`;
        return `${then.getDate()} ${SyncTime.MONTHS[then.getMonth()]}${year}, ${time}`;
    }
}
