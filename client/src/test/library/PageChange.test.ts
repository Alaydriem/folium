import { describe, expect, it } from "vitest";
import { PageChange } from "../../components/library/PageChange";

describe("page change", () => {
    it("reloads for the page and for the code and styles under its folder", () => {
        expect(PageChange.affects("a/page.html", ["a/page.html"])).toBe(true);
        expect(PageChange.affects("a/page.html", ["a/lib/draw.js"])).toBe(true);
        expect(PageChange.affects("a/page.html", ["a/look.css"])).toBe(true);
    });

    it("keeps the page for other files", () => {
        expect(PageChange.affects("a/page.html", ["b/draw.js", "a/note.md", "a/other.html"])).toBe(
            false,
        );
        expect(PageChange.affects("page.html", ["pictures/new.png"])).toBe(false);
    });
});
