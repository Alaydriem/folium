import { get, writable } from "svelte/store";
import { describe, expect, it, vi } from "vitest";
import { LookManager } from "../../js/app/LookManager";
import { FakeApi } from "../fake_api";

const REPO = FakeApi.REPO_ID;

async function open() {
    const api = new FakeApi();
    const trees = writable<Record<string, unknown>>({});
    const looks = new LookManager(api, api.events, trees);
    await looks.start();
    trees.set({ [REPO]: {} });
    await vi.waitFor(() => expect(get(looks.looks)[REPO]).toBeDefined());
    return { api, looks };
}

describe("look of a repo", () => {
    it("takes icon and color apart, each from the nearest folder that has it", async () => {
        const { looks } = await open();

        await looks.setIcon(REPO, "Garden", "plant");
        await looks.setColor(REPO, "Garden", "Leaf");
        await looks.setColor(REPO, "Garden/Beds", "Water");
        await looks.setIcon(REPO, "Garden/Beds/North", "sun");

        await vi.waitFor(() =>
            expect(looks.folderOf(REPO, "Garden/Beds/North/Peas.md")).toEqual({
                icon: "sun",
                color: "Water",
            }),
        );
        expect(looks.folderOf(REPO, "Garden/Beds")).toEqual({ icon: "plant", color: "Water" });
        expect(looks.folderOf(REPO, "Gardening/Peas.md")).toEqual({ icon: null, color: null });
    });

    it("gives the screens the pin under its new name after a rename", async () => {
        const { api, looks } = await open();
        const path = await api.createIdea(REPO, "Sow the peas").then((note) => note.path);
        await looks.setPin(REPO, path, true);
        await looks.setCover(REPO, path, "Pictures/peas.png");
        await vi.waitFor(() => expect(looks.isPinned(REPO, path)).toBe(true));

        await api.renameEntry(REPO, path, "Peas.md");

        await vi.waitFor(() => expect(looks.pins(REPO)).toEqual(["Peas.md"]));
        expect(get(looks.looks)[REPO].coverOf("Peas.md")).toBe("Pictures/peas.png");
        expect(looks.coverOf(REPO, path)).toBeNull();
    });

    it("reads a change that another device made", async () => {
        const { api, looks } = await open();
        const seen: boolean[] = [];
        looks.looks.subscribe((all) => seen.push(all[REPO]?.isPinned("Peas.md")));

        await api.setPin(REPO, "Peas.md", true);

        await vi.waitFor(() => expect(seen.at(-1)).toBe(true));
    });

    it("keeps a set and its cover through a rename, and drops a deleted cover", async () => {
        const { api, looks } = await open();
        await api.createFolder(REPO, null, "Icons");
        const note = await api.createIdea(REPO, "Sow the peas").then((made) => made.path);
        await api.renameEntry(REPO, note, "Icons/peas.md");

        await looks.markSet(REPO, "Icons", true);
        await looks.chooseSetCover(REPO, "Icons", "Icons/peas.md");
        await vi.waitFor(() =>
            expect(looks.setOf(REPO, "Icons")).toEqual({ cover: "Icons/peas.md" }),
        );

        await api.renameEntry(REPO, "Icons", "Symbols");
        await vi.waitFor(() =>
            expect(looks.setOf(REPO, "Symbols")).toEqual({ cover: "Symbols/peas.md" }),
        );
        expect(looks.setOf(REPO, "Icons")).toBeNull();

        await api.deleteEntry(REPO, "Symbols/peas.md");
        await vi.waitFor(() => expect(looks.setOf(REPO, "Symbols")).toEqual({ cover: null }));
    });
});
