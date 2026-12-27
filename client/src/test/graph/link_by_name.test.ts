import { get } from "svelte/store";
import { describe, expect, it, vi } from "vitest";
import { LinkByName } from "../../js/app/graph/LinkByName";
import { Overlays } from "../../js/app/overlay/Overlays";
import { GraphWorld } from "./graph_world";

// Types `name` after a click on the + of Garden/Beds, and gives the question that follows.
async function type(name: string) {
    const world = new GraphWorld();
    world.add("Garden/Beds of herbs", "Kitchen/Tools shelf", "Shed/Rake", "Rake", "Shed/Twine");
    const manager = world.manager();
    await manager.load();
    const link = vi.spyOn(manager, "link").mockResolvedValue();
    const overlays = new Overlays();
    const toast = vi.spyOn(overlays.toast, "show");
    const question = () => get(overlays.store.question);
    const done = new LinkByName(manager, overlays).ask(
        "Garden/Beds.md",
        manager.everything().nodes,
    );
    question()!.answer(true, name);
    await Promise.resolve();
    return { link, toast, done, question };
}

describe("a link by the name of a note", () => {
    it("adds it at once when exactly one note has that name", async () => {
        const { link, done, question } = await type("twine");
        await done;
        expect(question()).toBeNull();
        expect(link).toHaveBeenCalledWith("Garden/Beds.md", "Shed/Twine.md");
    });

    it("asks before it links a note that holds a part of the name", async () => {
        const { link, done, question } = await type("shel");
        expect(question()!.body).toBe("Add a link to Tools shelf at the end of Beds?");
        expect(link).not.toHaveBeenCalled();
        question()!.answer(false, "");
        await done;
        expect(link).not.toHaveBeenCalled();
    });

    it("never takes the note itself", async () => {
        const { link, done, question } = await type("beds");
        expect(question()!.body).toBe("Add a link to Beds of herbs at the end of Beds?");
        question()!.answer(true, "");
        await done;
        expect(link).toHaveBeenCalledWith("Garden/Beds.md", "Garden/Beds of herbs.md");
    });

    it("names the folder when two notes have the name", async () => {
        const { link, done, question } = await type("rake");
        expect(question()!.body).toBe("Add a link to Rake (at the top) at the end of Beds?");
        expect(link).not.toHaveBeenCalled();
        question()!.answer(true, "");
        await done;
        expect(link).toHaveBeenCalledWith("Garden/Beds.md", "Rake.md");
    });

    it("says when no note has the name", async () => {
        const { link, toast, done } = await type("zebra");
        await done;
        expect(toast).toHaveBeenCalledWith("No note with that name");
        expect(link).not.toHaveBeenCalled();
    });
});
