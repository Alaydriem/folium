import type { NoteVersion } from "../../js/bindings";

/** What the History page says of a version. */
export class VersionWords {
    private static readonly MONTHS = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];

    static when(atMs: number, nowMs: number): string {
        const at = new Date(atMs);
        const now = new Date(nowMs);
        const two = (part: number) => String(part).padStart(2, "0");
        const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
        if (at.toDateString() === now.toDateString()) return `Today ${time}`;
        const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
        if (at.toDateString() === yesterday.toDateString()) return `Yesterday ${time}`;
        const year = at.getFullYear() === now.getFullYear() ? "" : ` ${at.getFullYear()}`;
        return `${at.getDate()} ${VersionWords.MONTHS[at.getMonth()]}${year} ${time}`;
    }

    static back(atMs: number, nowMs: number): string {
        const when = VersionWords.when(atMs, nowMs).replace(/^[TY]/, (start) =>
            start.toLowerCase(),
        );
        return `The version of ${when} is back.`;
    }

    static device(device: string | null, ownDevice: string, mobile: boolean): string {
        if (device === null) return "Another program";
        if (device !== ownDevice) return device;
        return mobile ? "This phone" : "This PC";
    }

    static detail(
        version: Pick<NoteVersion, "device" | "lines" | "first">,
        ownDevice: string,
        mobile: boolean,
        now: boolean,
    ): string {
        const device = VersionWords.device(version.device, ownDevice, mobile);
        return `${device}, ${VersionWords.change(version, now)}`;
    }

    private static change(
        { lines, first }: Pick<NoteVersion, "lines" | "first">,
        now: boolean,
    ): string {
        if (now) return "as it is now";
        if (first) return "first version";
        if (lines === 0) return "no words changed";
        return lines === 1 ? "1 line changed" : `${lines} lines changed`;
    }
}
