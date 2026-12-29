import { describe, expect, it, vi } from "vitest";
import { AtlasKey } from "../../js/app/graph/AtlasKey";
import { AtlasManager } from "../../js/app/graph/AtlasManager";
import { LinkByName } from "../../js/app/graph/LinkByName";
import { Overlays } from "../../js/app/overlay/Overlays";
import type { PickerChoice } from "../../js/app/search/PickerChoice";
import type { SearchHit } from "../../js/bindings";
import { GraphWorld } from "./graph_world";

const hit = (path: string, repo = "sample") =>
    ({
        kind: "hit",
        embed: false,
        hit: { repo_id: repo, path } as SearchHit,
    }) satisfies PickerChoice;

async function links() {
    const world = new GraphWorld();
    const manager = world.manager();
    await manager.load();
    const link = vi.spyOn(manager, "link").mockResolvedValue();
    const overlays = new Overlays();
    const toast = vi.spyOn(overlays.toast, "show");
    return { world, manager, link, toast, links: new LinkByName(manager, overlays) };
}

describe("a link to what the picker gave", () => {
    it("adds it at once, whatever note it is", async () => {
        const { world, link, links: by } = await links();
        await by.take("Garden/Beds.md", hit("Loose.md"), world.api);
        expect(link).toHaveBeenCalledExactlyOnceWith("Garden/Beds.md", "Loose.md");
    });

    it("makes a new note beside the note of the link first", async () => {
        const { world, link, links: by } = await links();
        const made = vi.spyOn(world.api, "createNote");
        await by.take("Garden/Beds.md", { kind: "new", name: "Sage" }, world.api);
        expect(made).toHaveBeenCalledExactlyOnceWith("sample", "Garden", "Sage");
        expect(link).toHaveBeenCalledExactlyOnceWith("Garden/Beds.md", "Garden/Sage.md");
    });

    it("says when the new note was not made", async () => {
        const { world, link, toast, links: by } = await links();
        vi.spyOn(world.api, "createNote").mockRejectedValue("no");
        await by.take("Garden/Beds.md", { kind: "new", name: "Sage" }, world.api);
        expect(toast).toHaveBeenCalledWith(expect.stringContaining("The note was not made."));
        expect(link).not.toHaveBeenCalled();
    });

    it("names the notes of several notebooks as their picture does", async () => {
        const world = new GraphWorld();
        const atlas = new AtlasManager([
            { id: "sample", name: "Sample", manager: world.manager() },
        ]);
        await atlas.load();
        const link = vi.spyOn(atlas, "link").mockResolvedValue();
        const by = new LinkByName(atlas, new Overlays());
        const from = AtlasKey.of("sample", "Garden/Beds.md");
        expect(atlas.noteOf(from)).toEqual({ id: "sample", path: "Garden/Beds.md" });
        await by.take(from, hit("Loose.md"), world.api);
        expect(link).toHaveBeenCalledExactlyOnceWith(from, AtlasKey.of("sample", "Loose.md"));
    });

    it("says so when the linked note is not in the picture that shows", async () => {
        const { world, toast, links: by } = await links();
        await by.take("Garden/Beds.md", hit("Loose.md"), world.api, () => true);
        expect(toast).not.toHaveBeenCalled();
        await by.take("Garden/Beds.md", hit("Loose.md"), world.api, () => false);
        expect(toast).toHaveBeenCalledExactlyOnceWith("Linked. That note is not in this view.");
    });

    it("refuses a new name that a link cannot hold", async () => {
        const { world, link, toast, links: by } = await links();
        const made = vi.spyOn(world.api, "createNote");
        await by.take("Garden/Beds.md", { kind: "new", name: "a|b" }, world.api);
        expect(toast).toHaveBeenCalledWith("A name cannot hold [ ] | # or ^.");
        expect(made).not.toHaveBeenCalled();
        expect(link).not.toHaveBeenCalled();
    });

    it("says that a link stays inside one notebook", () => {
        const manager = new GraphWorld().manager();
        const overlays = new Overlays();
        const toast = vi.spyOn(overlays.toast, "show");
        const by = new LinkByName(manager, overlays);
        expect(by.allowed("Garden/Beds.md", "Rake.md")).toBe(true);
        expect(toast).not.toHaveBeenCalled();

        vi.spyOn(manager, "linkable").mockReturnValue(false);
        expect(by.allowed("Garden/Beds.md", "Rake.md")).toBe(false);
        expect(toast).toHaveBeenCalledWith("Links work inside one notebook.");
    });
});
