import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FolderWait } from "../../js/app/files/FolderWait";
import { AppStore } from "../../js/app/services/AppStore";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;

describe("a drag that waits on a folder", () => {
    let world: World;
    let wait: FolderWait;

    const open = () => get(world.services.tree.openFolders)[REPO] ?? [];
    const kept = async () => {
        await world.services.tree.saved();
        const store = await AppStore.load();
        return (await store.get<Record<string, string[]>>("tree-open"))?.[REPO] ?? [];
    };
    const rest = (folder: string) => {
        wait.over(folder);
        vi.advanceTimersByTime(FolderWait.DELAY);
    };

    beforeEach(async () => {
        await World.clear();
        world = new World();
        world.api.changeOnDisk(REPO, "Beds/Water plan.md", "");
        world.api.changeOnDisk(REPO, "Plants/Climbers/Ivy.md", "");
        world.api.changeOnDisk(REPO, "Plants/Seed orders/List.md", "");
        world.api.changeOnDisk(REPO, "Tools/Spade.md", "");
        await world.services.tree.start();
        await world.services.tree.load(REPO);
        wait = new FolderWait(world.services.tree, REPO);
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });

    afterEach(() => {
        wait.stop();
        vi.useRealTimers();
    });

    it("a_folder_opens_after_a_wait", async () => {
        wait.over("Plants");
        vi.advanceTimersByTime(600);
        expect(open()).not.toContain("Plants");
        // A pointer that rests sends the same folder again and again.
        wait.over("Plants");
        vi.advanceTimersByTime(100);
        expect(open()).toContain("Plants");

        rest("Plants/Climbers");
        expect(open()).toEqual(["Plants", "Plants/Climbers"]);

        wait.over("Plants/Seed orders");
        expect(open()).toEqual(["Plants"]);

        wait.over("Tools");
        expect(open()).toEqual([]);

        rest("Plants");
        wait.over(null);
        expect(open()).toEqual([]);

        rest("Plants");
        // Escape ends the drag.
        wait.stop();
        expect(open()).toEqual([]);
        vi.useRealTimers();
        expect(await kept()).toEqual([]);
    });

    it("leaves a folder open that was open before", () => {
        world.services.tree.toggle(REPO, "Plants", true);

        rest("Plants");
        wait.over("Tools");
        wait.stop();

        expect(open()).toEqual(["Plants"]);
    });

    it("forgets the wait when the pointer goes on", () => {
        wait.over("Plants");
        vi.advanceTimersByTime(600);
        wait.over("Tools");
        vi.advanceTimersByTime(600);

        expect(open()).toEqual([]);
    });

    it("opens no folder that is gone", async () => {
        rest("Gone");

        expect(open()).toEqual([]);
    });

    it("after_a_drop_the_way_stays_open", async () => {
        world.services.tree.toggle(REPO, "Beds", true);
        rest("Tools");
        // A folder inside keeps the one above, so the drag goes there through the one above.
        rest("Plants");
        rest("Plants/Climbers");

        wait.drop("Plants/Climbers");
        wait.stop();

        expect(open()).toEqual(["Beds", "Plants", "Plants/Climbers"]);
        vi.useRealTimers();
        expect(await kept()).toEqual(["Beds", "Plants", "Plants/Climbers"]);
    });

    it("closes the folders that are not on the way of the drop", () => {
        rest("Plants");
        rest("Plants/Climbers");

        wait.drop("Tools");

        expect(open()).toEqual([]);
    });
});
