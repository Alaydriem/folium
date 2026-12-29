import { beforeEach, describe, expect, it, vi } from "vitest";
import { FileActions } from "../../js/app/FileActions";
import { FolderUses } from "../../js/app/files/FolderUses";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;

describe("the folders that were used last", () => {
    let world: World;
    let uses: FolderUses;
    const folders = ["Beds", "Orchard", "Plants", "Seasons", "Tools", "Plants/Climbers"];

    beforeEach(async () => {
        await World.clear();
        world = new World();
        uses = world.services.folderUses;
        folders.forEach((folder) => world.api.changeOnDisk(REPO, `${folder}/Plan.md`, ""));
        await world.services.tree.load(REPO);
    });

    it("the_last_five_folders", async () => {
        for (const folder of ["Beds", "Orchard", "Plants", "Seasons", "Tools"]) {
            await uses.used(REPO, folder);
        }
        await uses.used(REPO, "Orchard");
        expect(uses.last(REPO)).toEqual(["Orchard", "Tools", "Seasons", "Plants", "Beds"]);

        await uses.used(REPO, "");
        expect(uses.last(REPO)).toEqual(["", "Orchard", "Tools", "Seasons", "Plants"]);
    });

    it("keeps the place of a renamed folder and of the folders in it", async () => {
        const actions = new FileActions(world.services);
        for (const folder of ["Plants/Climbers", "Beds", "Plants", "Tools"]) {
            await uses.used(REPO, folder);
        }

        await actions.renameTo(REPO, "Plants", "Greens");

        await vi.waitFor(() =>
            expect(uses.last(REPO)).toEqual(["Tools", "Greens", "Beds", "Greens/Climbers"]),
        );
    });

    it("keeps the old name when the rename fails", async () => {
        await uses.used(REPO, "Plants");
        vi.spyOn(world.api, "renameEntry").mockRejectedValue("locked");

        await new FileActions(world.services).renameTo(REPO, "Plants", "Greens");

        expect(uses.last(REPO)).toEqual(["Plants"]);
    });

    it("gives no folder that is gone", async () => {
        await uses.used(REPO, "Beds");
        await uses.used(REPO, "Tools");

        await world.api.deleteEntry(REPO, "Tools/Plan.md");
        await world.services.tree.load(REPO);

        expect(uses.last(REPO)).toEqual(["Beds"]);
    });

    it("keeps them for the next start, for each notebook", async () => {
        await uses.used(REPO, "Beds");
        await uses.used("other", "Shed");

        const next = new World().services.folderUses;

        await vi.waitFor(() => expect(next.last(REPO)).toEqual(["Beds"]));
        expect(next.last("other")).toEqual(["Shed"]);
    });
});
