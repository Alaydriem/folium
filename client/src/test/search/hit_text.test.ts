import { describe, expect, it } from "vitest";
import { HitText } from "../../components/search/HitText";

describe("HitText", () => {
    it("cuts the excerpt at the offsets of the found words", () => {
        const parts = HitText.parts("A boat in the harbor, a second boat.", [
            [2, 6],
            [31, 35],
        ]);

        expect(parts.filter((part) => part.found).map((part) => part.text)).toEqual([
            "boat",
            "boat",
        ]);
        expect(parts.map((part) => part.text).join("")).toBe(
            "A boat in the harbor, a second boat.",
        );
    });

    it("gives the folders above a file", () => {
        expect(HitText.folders("World/Places/harbor.md")).toEqual(["World", "Places"]);
    });
});
