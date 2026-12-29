import { describe, expect, it } from "vitest";
import { RepoDye } from "../../components/repos/RepoDye";
import { RepoMark } from "../../components/shell/RepoMark";

describe("the color and icon of a notebook", () => {
    it("has twelve colors in the order of the picker, each with its own token", () => {
        expect(RepoDye.ALL).toEqual([
            "Red",
            "Orange",
            "Yellow",
            "Olive",
            "Green",
            "Mint",
            "Teal",
            "Blue",
            "Purple",
            "Pink",
            "Sand",
            "Gray",
        ]);
        const tokens = RepoDye.ALL.map((dye) => RepoDye.of({ color: "Purple", dye }));

        expect(new Set(tokens).size).toBe(12);
    });

    it("gives the old color without a new one", () => {
        expect(RepoDye.of({ color: "Blue", dye: null })).toBe("var(--color-water)");
        expect(RepoMark.of({ color: "Green" })).toBe("var(--color-leaf)");
    });

    it("gives the old color for a name of a later version", () => {
        expect(RepoDye.of({ color: "Green", dye: "Mauve" })).toBe("var(--color-leaf)");
        expect(RepoDye.of({ color: "Green", dye: "toString" })).toBe("var(--color-leaf)");
    });

    it("gives the new color before the old one", () => {
        expect(RepoMark.of({ color: "Blue", dye: "Teal" })).toBe("var(--color-water)");
        expect(RepoDye.of({ color: "Orange", dye: "Gray" })).toBe("var(--color-gray)");
    });

    it("gives the book without an icon, or for one of a later version", () => {
        expect(RepoDye.icon({ icon: null })).toBe("book");
        expect(RepoDye.icon({ icon: "rocket" })).toBe("book");
        expect(RepoDye.icon({ icon: "plant" })).toBe("plant");
    });

    it("shows an icon on the mark only for a notebook that has one", () => {
        expect(RepoDye.shownIcon({ icon: null })).toBeNull();
        expect(RepoDye.shownIcon({ icon: "plant" })).toBe("plant");
    });
});
