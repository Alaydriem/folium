import { describe, expect, it } from "vitest";
import { HistoryText } from "../../components/sync/HistoryText";
import type { HistoryFile } from "../../js/bindings";

const DAY = 86_400_000;

describe("HistoryText", () => {
    it("counts the days that a deleted file stays", () => {
        expect(HistoryText.left(0, 0)).toBe("30 days left");
        expect(HistoryText.left(0, 3 * DAY + 1)).toBe("27 days left");
        expect(HistoryText.left(0, 29 * DAY)).toBe("1 day left");
        expect(HistoryText.left(0, 31 * DAY)).toBe("0 days left");
    });

    const file = (
        path: string,
        change: HistoryFile["change"],
        lines: number | null = null,
    ): HistoryFile => ({ path, change, lines, from: null });

    it("says what a sync did to a note and to a page", () => {
        const words = (one: HistoryFile) => HistoryText.change(one);

        expect(words(file("a.md", "Modified", 4))).toBe("4 lines changed");
        expect(words(file("a.md", "Modified", 1))).toBe("1 line changed");
        expect(words(file("a.md", "Modified"))).toBe("Changed");
        expect(words(file("a.md", "Modified", 0))).toBe("Changed");
        expect(words(file("a.HTML", "Modified"))).toBe("Page changed");
        expect(words(file("a.md", "Added"))).toBe("New note");
        expect(words(file("a.htm", "Added"))).toBe("New page");
        expect(words(file("a.md", "Renamed", 0))).toBe("Renamed");
        expect(words(file("a.md", "Renamed", 2))).toBe("2 lines changed");
        // A new name with new words: only 0 says that the words are the same.
        expect(words(file("a.md", "Renamed"))).toBe("Changed");
        expect(words(file("a.html", "Renamed", 0))).toBe("Renamed");
        expect(words(file("a.html", "Renamed"))).toBe("Page changed");
        expect(words(file("a.markdown", "Added"))).toBe("New note");
        expect(words(file("a.png", "Added"))).toBe("Added");
        expect(words(file("a.md", "Deleted"))).toBe("Deleted");
    });

    it("has a change page for a note and a page that are still there after the sync", () => {
        expect(HistoryText.page(file("a.md", "Modified"))).toBe("note");
        expect(HistoryText.page(file("a.html", "Added"))).toBe("page");
        expect(HistoryText.page(file("a.py", "Modified"))).toBeNull();
        expect(HistoryText.page(file("a.md", "Deleted"))).toBeNull();
        expect(HistoryText.page(file("a.MARKDOWN", "Modified"))).toBe("note");
    });

    it("has no change page for a page in a hidden folder, which does not run", () => {
        expect(HistoryText.page(file(".drafts/a.html", "Modified"))).toBeNull();
        expect(HistoryText.page(file("Seasons/.old/a.htm", "Modified"))).toBeNull();
        // A note there opens as any note does.
        expect(HistoryText.page(file(".drafts/a.md", "Modified"))).toBe("note");
    });
});
