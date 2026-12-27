import { describe, expect, it } from "vitest";
import { LabelPlacer } from "../../js/app/graph/LabelPlacer";

describe("graph names", () => {
    it("gives the room to the most linked note", () => {
        const placer = new LabelPlacer();
        const placed = placer.place([
            { path: "few", left: 0, top: 0, width: 60, height: 18, links: 1 },
            { path: "many", left: 30, top: 5, width: 60, height: 18, links: 9 },
            { path: "far", left: 300, top: 0, width: 60, height: 18, links: 1 },
        ]);

        expect([...placed].sort()).toEqual(["far", "many"]);
    });
});
