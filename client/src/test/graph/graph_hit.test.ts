import { describe, expect, it } from "vitest";
import { GraphWorld } from "./graph_world";

describe("graph pointer", () => {
    it("finds the note under a point, or the line, or nothing", async () => {
        const world = new GraphWorld();
        world.layout.placed = [
            { path: "Garden/Beds.md", x: 0, y: 0 },
            { path: "Garden/Tools.md", x: 200, y: 0 },
            { path: "Kitchen/Bread.md", x: 200, y: 200 },
            { path: "Kitchen/Soup.md", x: 0, y: 200 },
        ];
        const view = await world.view();

        expect(view.hit(3, 2)).toEqual({ kind: "node", path: "Garden/Beds.md" });
        expect(view.hit(100, 3)).toEqual({
            kind: "line",
            a: "Garden/Beds.md",
            b: "Garden/Tools.md",
        });
        expect(view.hit(100, 100)).toBeNull();
    });
});
