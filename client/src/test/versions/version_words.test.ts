import { describe, expect, it } from "vitest";
import { VersionWords } from "../../components/versions/VersionWords";
import type { NoteVersion } from "../../js/bindings";

const now = new Date(2026, 11, 28, 10, 0).getTime();
const at = (year: number, month: number, day: number, hour: number, minute: number) =>
    new Date(year, month, day, hour, minute).getTime();

const version = (over: Partial<NoteVersion> = {}): NoteVersion => ({
    id: "a1",
    path: "Garden/Water plan.md",
    at_ms: now,
    device: "Desk",
    lines: 4,
    first: false,
    since: null,
    ...over,
});

describe("when a version was made", () => {
    it("says the day and the time of 24 hours", () => {
        expect(VersionWords.when(at(2026, 11, 28, 9, 12), now)).toBe("Today 09:12");
        expect(VersionWords.when(at(2026, 11, 27, 21, 40), now)).toBe("Yesterday 21:40");
        expect(VersionWords.when(at(2026, 11, 26, 18, 5), now)).toBe("26 December 18:05");
        expect(VersionWords.when(at(2025, 5, 14, 7, 12), now)).toBe("14 June 2025 07:12");
    });

    it("says yesterday also over the end of a year", () => {
        const newYear = at(2027, 0, 1, 8, 0);
        expect(VersionWords.when(at(2026, 11, 31, 23, 0), newYear)).toBe("Yesterday 23:00");
    });

    it("says it inside a sentence", () => {
        expect(VersionWords.back(at(2026, 11, 27, 21, 40), now)).toBe(
            "The version of yesterday 21:40 is back.",
        );
        expect(VersionWords.back(at(2026, 11, 26, 18, 5), now)).toBe(
            "The version of 26 December 18:05 is back.",
        );
    });
});

describe("the line under a version", () => {
    const detail = (over: Partial<NoteVersion>, mobile = false, asNow = false) =>
        VersionWords.detail(version(over), "Desk", mobile, asNow);

    it("names this device by its kind and another one by its name", () => {
        expect(detail({})).toBe("This PC, 4 lines changed");
        expect(detail({}, true)).toBe("This phone, 4 lines changed");
        expect(detail({ device: "Phone", lines: 1 })).toBe("Phone, 1 line changed");
        expect(detail({ device: null, lines: 2 })).toBe("Another program, 2 lines changed");
    });

    it("says what kind of version it is in the place of the count", () => {
        expect(detail({ first: true })).toBe("This PC, first version");
        expect(detail({}, false, true)).toBe("This PC, as it is now");
        expect(detail({ first: true }, false, true)).toBe("This PC, as it is now");
        expect(detail({ lines: 0 })).toBe("This PC, no words changed");
    });
});
