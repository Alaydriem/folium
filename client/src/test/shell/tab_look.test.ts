import { describe, expect, it } from "vitest";
import { TabLook } from "../../components/shell/TabLook";

describe("the name of a tab", () => {
    it("is that of the note for the History of the note", () => {
        const at = { repoId: "sample", path: "Beds/Greenhouse.md" };

        expect(TabLook.label({ kind: "versions", ...at })).toBe("Greenhouse");
        expect(TabLook.label({ kind: "versions", ...at })).toBe(
            TabLook.label({ kind: "note", ...at }),
        );
    });
});
