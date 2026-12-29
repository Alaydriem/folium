import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VersionsManager } from "../../js/app/VersionsManager";
import type { ToastAction } from "../../js/app/overlay/Toast";
import type { VersionText } from "../../js/bindings";
import { FakeApi } from "../fake_api";

const REPO = FakeApi.REPO_ID;
const PATH = "Garden/Herbs.md";
const NOW_TEXT = "Water the mint at dusk.\n";

describe("the versions of one note", () => {
    let api: FakeApi;
    let calls: string[];
    let said: [string, ToastAction | undefined][];
    let saving: () => Promise<void>;
    let opened: number;
    let manager: VersionsManager;

    beforeEach(async () => {
        api = new FakeApi();
        api.changeOnDisk(REPO, PATH, NOW_TEXT);
        calls = [];
        said = [];
        opened = 0;
        saving = async () => {
            calls.push("save");
        };
        for (const name of ["noteVersions", "bringBackVersion", "undoBringBack"] as const) {
            const real = api[name].bind(api) as (...args: unknown[]) => Promise<never>;
            vi.spyOn(api, name).mockImplementation((...args: unknown[]) => {
                calls.push(name);
                return real(...args);
            });
        }
        manager = new VersionsManager(
            api,
            api.events,
            REPO,
            PATH,
            () => saving(),
            (message, action) => said.push([message, action]),
            async () => {
                opened += 1;
            },
        );
        await manager.start();
    });

    const loaded = async () => {
        await manager.load();
        calls.length = 0;
        return get(manager.rows);
    };

    const fail = () => {
        saving = async () => {
            throw new Error("disk full");
        };
    };

    it("saves the open note and then reads the list", async () => {
        await manager.load();

        expect(calls).toEqual(["save", "noteVersions"]);
        expect(get(manager.rows).map((row) => [row.id, row.now])).toEqual([
            ["7c41d0e", true],
            ["1f0c2a9", false],
        ]);
    });

    it("puts the text that no version holds in the first row", async () => {
        api.noteVersionList = { ...api.noteVersionList, unkept: { at_ms: 5, lines: 1 } };
        const text = vi.spyOn(api, "noteVersion");

        const rows = await loaded();
        await manager.choose(rows[0].key);

        expect(rows.map((row) => [row.id, row.now])).toEqual([
            [null, true],
            ["7c41d0e", false],
            ["1f0c2a9", false],
        ]);
        expect(text).toHaveBeenCalledWith(REPO, PATH, null, null);
    });

    it("reads again after a sync and after a change of this note", async () => {
        await loaded();
        const reads = () => calls.filter((call) => call === "noteVersions").length;

        api.events.emitSyncState({ repo_id: REPO, state: { kind: "Running" } });
        api.changeOnDisk(REPO, "Garden/Beds.md", "Peas.\n");
        expect(reads()).toBe(0);

        api.events.emitSyncState({
            repo_id: REPO,
            state: { kind: "Idle", at_ms: 1, local: false },
        });
        await vi.waitFor(() => expect(reads()).toBe(1));

        api.changeOnDisk(REPO, PATH, "Water the sage.\n");
        await vi.waitFor(() => expect(reads()).toBe(2));
    });

    it("asks for the marks of a whole session and brings back its newest text", async () => {
        const since = { id: "0a1b2c3", path: "Garden/Old herbs.md" };
        const [newest, older] = api.noteVersionList.versions;
        api.noteVersionList = { ...api.noteVersionList, versions: [newest, { ...older, since }] };
        const text = vi.spyOn(api, "noteVersion");

        const rows = await loaded();
        await manager.choose(rows[1].key);
        await manager.bringBack(rows[1].key);

        expect(text).toHaveBeenCalledWith(REPO, PATH, "1f0c2a9", since);
        expect(api.bringBackVersion).toHaveBeenCalledWith(REPO, PATH, "1f0c2a9", PATH);
    });

    // The newest session gets one more version, and the older one too.
    const grow = () => {
        const [newest, older] = api.noteVersionList.versions;
        api.noteVersionList = {
            ...api.noteVersionList,
            versions: [
                { ...newest, id: "9e00001", since: { id: newest.id, path: PATH } },
                { ...older, id: "9e00002", since: { id: older.id, path: PATH } },
            ],
        };
    };

    it.each([
        ["the newest row, as a wide page does", 0, "9e00001", "7c41d0e"],
        ["an older row, as a narrow page does", 1, "9e00002", "1f0c2a9"],
    ])("keeps the choice on its session: %s", async (_name, at, id, start) => {
        const rows = await loaded();
        await manager.choose(rows[at].key);
        grow();
        const text = vi
            .spyOn(api, "noteVersion")
            .mockResolvedValue({ parts: [{ change: "Added", text: "rue\n" }] });
        const seen: unknown[] = [];
        const stop = manager.text.subscribe((value) => seen.push(value));

        await manager.load();
        stop();

        expect(get(manager.chosen)).toBe(id);
        expect(text).toHaveBeenLastCalledWith(REPO, PATH, id, { id: start, path: PATH });
        expect(get(manager.text)?.parts[0].text).toBe("rue\n");
        // The old text stays until the new one is there.
        expect(seen).not.toContain(null);
    });

    it("goes to the row that holds the text once that has a version", async () => {
        const list = api.noteVersionList;
        api.noteVersionList = { ...list, unkept: { at_ms: 5, lines: 1 } };
        const rows = await loaded();
        await manager.choose(rows[0].key);
        api.noteVersionList = {
            ...list,
            versions: [{ ...list.versions[0], id: "9e00003" }, ...list.versions],
        };

        await manager.load();

        expect(get(manager.chosen)).toBe("9e00003");
    });

    const none = { versions: [], more: false, cut: false, unkept: null };

    const keep = async (kept: boolean, paused = false) => {
        const [repo] = await api.listRepos();
        await api.updateRepo(REPO, repo.name, { ...repo.settings, sync_on: kept });
        const app = await api.getAppSettings();
        await api.setAppSettings({ ...app, sync_paused: paused });
        api.noteVersionList = none;
        return vi.spyOn(api, "noteLeft");
    };

    it("asks once for the version that a note with none still waits for", async () => {
        const left = await keep(true);

        await manager.load();
        await manager.load();

        expect(left.mock.calls).toEqual([[REPO]]);
        expect([get(manager.loaded), get(manager.failed)]).toEqual([true, false]);
    });

    it.each([
        ["keeps no versions", false, false],
        ["is paused with all the others", true, true],
    ])("asks for no version when the notebook %s", async (_why, kept, paused) => {
        const left = await keep(kept, paused);

        await manager.load();

        expect(left).not.toHaveBeenCalled();
    });

    it("asks for no version when there are some", async () => {
        const list = api.noteVersionList;
        const left = await keep(true);
        api.noteVersionList = list;

        await manager.load();

        expect(left).not.toHaveBeenCalled();
    });

    it("drops the answer for an earlier choice", async () => {
        const rows = await loaded();
        let answer!: (text: VersionText) => void;
        const slow = new Promise<VersionText>((resolve) => (answer = resolve));
        vi.spyOn(api, "noteVersion")
            .mockReturnValueOnce(slow)
            .mockResolvedValueOnce({ parts: [{ change: "Same", text: "later\n" }] });

        const first = manager.choose(rows[0].key);
        await manager.choose(rows[1].key);
        answer({ parts: [{ change: "Same", text: "earlier\n" }] });
        await first;

        expect(get(manager.text)?.parts[0].text).toBe("later\n");
    });

    it("saves the open note before it brings a version back", async () => {
        const rows = await loaded();

        await manager.bringBack(rows[1].key);

        expect(calls.filter((call) => call !== "noteVersions").slice(0, 2)).toEqual([
            "save",
            "bringBackVersion",
        ]);
        expect(api.bringBackVersion).toHaveBeenCalledWith(REPO, PATH, "1f0c2a9", PATH);
        expect(opened).toBe(1);
        expect(said[0][0]).toMatch(/^The version of .+ is back\.$/);
        expect(said[0][1]?.label).toBe("Undo");
    });

    it("brings nothing back when the save fails", async () => {
        const rows = await loaded();
        fail();

        await manager.bringBack(rows[1].key);

        expect(api.bringBackVersion).not.toHaveBeenCalled();
        expect(opened).toBe(0);
        expect(said.map(([message]) => message)).toEqual([
            "Could not save the note, so nothing was brought back.",
        ]);
    });

    it("takes one press at a time", async () => {
        const rows = await loaded();

        await Promise.all([manager.bringBack(rows[1].key), manager.bringBack(rows[1].key)]);

        expect(api.bringBackVersion).toHaveBeenCalledTimes(1);
    });

    it("offers no Undo when nothing was replaced", async () => {
        api.broughtText = NOW_TEXT;
        const rows = await loaded();

        await manager.bringBack(rows[1].key);

        expect(said[0][1]).toBeUndefined();
    });

    const broughtBack = async () => {
        const rows = await loaded();
        await manager.bringBack(rows[1].key);
        manager.cleanup();
        calls.length = 0;
        return said[0][1]!;
    };

    it("saves the open note before Undo, also after the page is gone", async () => {
        const undo = await broughtBack();

        undo.run();

        await vi.waitFor(() => expect(calls).toEqual(["save", "undoBringBack"]));
        await vi.waitFor(async () =>
            expect((await api.openDocument(REPO, PATH)).text).toBe(NOW_TEXT),
        );
        expect(said).toHaveLength(1);
    });

    it("undoes nothing when the save before it fails", async () => {
        const undo = await broughtBack();
        fail();

        undo.run();

        await vi.waitFor(() =>
            expect(said.at(-1)![0]).toBe("Could not save the note, so nothing was undone."),
        );
        expect(api.undoBringBack).not.toHaveBeenCalled();
    });

    it("says that the note stays when it changed since", async () => {
        const undo = await broughtBack();
        api.changeOnDisk(REPO, PATH, "Typed after.\n");

        undo.run();

        await vi.waitFor(() =>
            expect(said.at(-1)![0]).toBe("The note changed since, so it stays as it is."),
        );
    });
});
