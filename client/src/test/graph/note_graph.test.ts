import { get } from "svelte/store";
import { describe, expect, it } from "vitest";
import { LinkPlace } from "../../js/app/graph/LinkPlace";
import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
import { GraphWorld } from "./graph_world";

describe("graph beside a note", () => {
    it("opens and closes for one note only", () => {
        const requests = new NoteGraphRequests();

        requests.toggle("sample", "Garden/Beds.md");

        expect(get(requests.open).has(NoteGraphRequests.key("sample", "Garden/Beds.md"))).toBe(
            true,
        );
        expect(get(requests.open).size).toBe(1);
        requests.toggle("sample", "Garden/Beds.md");
        expect(get(requests.open).size).toBe(0);
    });

    it("sends a link of the card to its line in the note", () => {
        const hit = LinkPlace.hit("sample", {
            from_path: "Garden/Beds.md",
            to_path: "Garden/Tools.md",
            raw: "[[Tools]]",
            start: 20,
            end: 29,
            sentence: "See [[Tools]].",
            choices: [],
        });

        expect(hit.path).toBe("Garden/Beds.md");
        expect([hit.at, hit.excerpt, hit.ranges]).toEqual([20, "[[Tools]]", [[0, 9]]]);
    });
});

describe("graph that cannot load", () => {
    it("says so and loads on the next try", async () => {
        const world = new GraphWorld();
        const read = world.api.getGraph;
        world.api.getGraph = async () => {
            throw new Error("busy");
        };
        const manager = world.manager();

        await manager.load();
        expect(get(manager.failed)).toBe(true);

        world.api.getGraph = read;
        await manager.load();
        expect(get(manager.failed)).toBe(false);
        expect(manager.current().lines).toHaveLength(3);
    });
});
