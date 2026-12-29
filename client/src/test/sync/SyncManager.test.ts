import { get } from "svelte/store";
import { describe, expect, it, vi } from "vitest";
import { SyncManager } from "../../js/app/SyncManager";
import type { SyncState } from "../../js/bindings";
import { FakeApi } from "../fake_api";

const asking: SyncState = {
    kind: "NeedsYou",
    deletions: { incoming: false, count: 25, still_on_disk: 0, folders: [], rule: null },
    conflicts: [],
    author_missing: false,
};

async function open(flush: () => Promise<void> = async () => {}) {
    const api = new FakeApi();
    const manager = new SyncManager(api, api.events, FakeApi.REPO_ID, flush);
    await manager.start();
    return { api, manager };
}

describe("sync manager", () => {
    it("never answers a deletion question by itself", async () => {
        const api = new FakeApi();
        api.setSyncState(FakeApi.REPO_ID, asking);
        const answer = vi.spyOn(api, "answerDeletions");
        const manager = new SyncManager(api, api.events, FakeApi.REPO_ID, async () => {});
        await manager.start();
        await manager.loadHidden();
        api.setSyncState(FakeApi.REPO_ID, { kind: "Running" });
        api.setSyncState(FakeApi.REPO_ID, asking);
        await manager.syncNow();
        await manager.loadHistory();
        manager.cleanup();
        expect(answer).not.toHaveBeenCalled();
    });

    it("sends the answer that the person picked, once, for two quick clicks", async () => {
        const { api, manager } = await open();
        api.setSyncState(FakeApi.REPO_ID, asking);
        const answer = vi.spyOn(api, "answerDeletions");
        await Promise.all([manager.answerDeletions("Keep"), manager.answerDeletions("Remove")]);
        expect(answer.mock.calls).toEqual([[FakeApi.REPO_ID, "Keep"]]);
    });

    it("follows the state that Rust sends", async () => {
        const { api, manager } = await open();
        api.setSyncState(FakeApi.REPO_ID, asking);
        expect(get(manager.state)).toEqual(asking);
    });

    it("keeps the question on the screen while another sync runs", async () => {
        const { api, manager } = await open();
        api.setSyncState(FakeApi.REPO_ID, asking);
        api.setSyncState(FakeApi.REPO_ID, { kind: "Running" });
        expect(get(manager.waiting)).toEqual(asking);
        api.setSyncState(FakeApi.REPO_ID, { kind: "Idle", at_ms: 1, local: false });
        expect(get(manager.waiting)).toBeNull();
    });

    it("saves open notes before it changes files, and changes none when that fails", async () => {
        const { api, manager } = await open(async () => {
            throw new Error("disk full");
        });
        const conflict = vi.spyOn(api, "answerConflict");
        const restore = vi.spyOn(api, "restoreVersion");
        expect(await manager.answerConflict("a.md", "Mine")).toBe(false);
        expect(await manager.restoreVersion("1f0c2a9", "a.md")).toBe(false);
        expect(conflict).not.toHaveBeenCalled();
        expect(restore).not.toHaveBeenCalled();
        expect(get(manager.failure)).toBeTruthy();
    });

    it("restores a version as a new edit of the file, after the open notes are saved", async () => {
        const order: string[] = [];
        const { api, manager } = await open(async () => void order.push("saved"));
        const path = (await api.listTree(FakeApi.REPO_ID)).find((row) => row.kind === "Note")!.path;
        const before = await api.openDocument(FakeApi.REPO_ID, path);
        const restore = vi.spyOn(api, "restoreVersion");
        await manager.loadHistory();
        expect(await manager.restoreVersion("1f0c2a9", path)).toBe(true);
        expect(order).toEqual(["saved"]);
        expect(restore).toHaveBeenCalledWith(FakeApi.REPO_ID, "1f0c2a9", path);
        expect((await api.openDocument(FakeApi.REPO_ID, path)).version).not.toBe(before.version);
    });

    it("lists deleted files and brings one back", async () => {
        const { api, manager } = await open();
        const path = (await api.listTree(FakeApi.REPO_ID)).find((row) => row.kind === "Note")!.path;
        await api.deleteEntry(FakeApi.REPO_ID, path);
        await manager.loadHistory();
        const [item] = get(manager.trash);
        expect(item.path).toBe(path);
        expect(await manager.restoreTrash(item.id)).toBe(path);
        expect(get(manager.trash)).toEqual([]);
    });

    it("turns the group at the top of the repo into no folder", async () => {
        const { api, manager } = await open();
        const keep = vi.spyOn(api, "keepHidden");
        await manager.keepHidden("");
        await manager.keepHidden("Drafts");
        expect(keep.mock.calls).toEqual([
            [FakeApi.REPO_ID, null],
            [FakeApi.REPO_ID, "Drafts"],
        ]);
    });
});
