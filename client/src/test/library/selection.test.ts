import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Selection } from "../../components/library/Selection";
import { FileActions } from "../../js/app/FileActions";
import type { TreeEntry } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;
const SHOWN = ["a", "b", "c", "d"];

function entry(path: string, kind: TreeEntry["kind"] = "Artifact"): TreeEntry {
    const name = path.slice(path.lastIndexOf("/") + 1);
    return { path, name, kind, modified_ms: 0, note_count: 0, ignored: false };
}

describe("what is picked", () => {
    const picked = (selection: Selection) => [...get(selection.picked)].sort();

    it("adds and drops one", () => {
        const selection = new Selection();
        selection.toggle("a");
        selection.toggle("c");
        expect(picked(selection)).toEqual(["a", "c"]);
        selection.toggle("a");
        expect(picked(selection)).toEqual(["c"]);
    });

    it("picks the row from the last one, in either direction", () => {
        const selection = new Selection();
        selection.toggle("c");
        selection.extend(SHOWN, "a");
        expect(picked(selection)).toEqual(["a", "b", "c"]);
        selection.extend(SHOWN, "d");
        expect(picked(selection)).toEqual(["a", "b", "c", "d"]);
    });

    it("picks one with Shift when nothing was picked before", () => {
        const selection = new Selection();
        selection.extend(SHOWN, "b");
        expect(picked(selection)).toEqual(["b"]);
    });

    it("picks all that is shown and drops what is no longer shown", () => {
        const selection = new Selection();
        selection.all(SHOWN);
        expect(picked(selection)).toEqual(SHOWN);
        selection.keep(["b", "d", "e"]);
        expect(picked(selection)).toEqual(["b", "d"]);
        selection.clear();
        expect(picked(selection)).toEqual([]);
    });

    it("counts a file inside a picked set once", () => {
        const entries = [
            entry("Tools/Icons/.attachments/Plan.md/a.png", "Image"),
            entry("Tools/Icons", "Folder"),
            entry("Tools/shed.html"),
        ];

        expect(Selection.outermost(entries).map((one) => one.path)).toEqual([
            "Tools/Icons",
            "Tools/shed.html",
        ]);
    });
});

describe("an action for several artifacts", () => {
    let world: World;
    let actions: FileActions;
    let toast: ReturnType<typeof vi.spyOn>;

    const file = (path: string, text = "page") => world.api.changeOnDisk(REPO, path, text);
    const files = async () =>
        (await world.api.listTree(REPO))
            .filter((one) => one.kind !== "Folder")
            .map((one) => one.path)
            .filter((path) => /^(Orchard|Plans|Shed)\//.test(path))
            .sort();
    const question = () =>
        vi.waitFor(() => {
            const open = get(world.services.overlays.store.question);
            expect(open).toBeTruthy();
            return open!;
        });
    const answer = async (yes: boolean) => (await question()).answer(yes, "");
    const message = () => toast.mock.calls.at(-1)![0] as string;
    const undo = () => (toast.mock.calls.at(-1)![1] as { run: () => void }).run();
    const rain = entry("Orchard/Rain chart.html");
    const beans = entry("Orchard/Bean rows.html");

    beforeEach(async () => {
        await World.clear();
        world = new World();
        actions = new FileActions(world.services);
        toast = vi.spyOn(world.services.overlays.toast, "show").mockImplementation(() => {});
        file(rain.path);
        file(beans.path);
        await world.api.createFolder(REPO, null, "Plans");
        await world.api.createFolder(REPO, "Orchard", "Plans");
    });

    const linkers = () => {
        file("Shed/One.md", "![[Rain chart.html]] [[Bean rows.html]]");
        file("Shed/Two.md", "[[Rain chart.html]]");
        file("Shed/Three.md", "[[Bean rows.html]]");
    };

    it("moves several that notes link to without a question", async () => {
        linkers();
        await actions.moveAll(REPO, [rain, beans], "Orchard/Plans");

        expect(get(world.services.overlays.store.question)).toBeNull();
        expect(await files()).toContain("Orchard/Plans/Rain chart.html");
        expect(await files()).toContain("Orchard/Plans/Bean rows.html");
        // The links name the files alone, so none of them needs a change.
        expect(message()).toBe("Moved 2 artifacts to Plans.");
    });

    it("moves nothing when the person says no", async () => {
        linkers();
        const preview = world.api.renamePreview.bind(world.api);
        vi.spyOn(world.api, "renamePreview").mockImplementation(async (repo, from, to) => ({
            ...(await preview(repo, from, to)),
            unread: [{ path: "Shed/Locked.md" }] as never,
        }));
        const rename = vi.spyOn(world.api, "renameEntry");
        const done = actions.moveAll(REPO, [rain, beans], "Plans");
        await answer(false);
        await done;

        expect(rename).not.toHaveBeenCalled();
    });

    it("moves the others when one fails, and Undo brings back those", async () => {
        const kale = entry("Orchard/Kale.html");
        file(kale.path);
        const rename = world.api.renameEntry.bind(world.api);
        vi.spyOn(world.api, "renameEntry").mockImplementation(async (repo, from, to) => {
            if (from === beans.path) throw "locked";
            return rename(repo, from, to);
        });

        await actions.moveAll(REPO, [rain, beans, kale], "Plans");

        expect(message()).toBe("Moved 2 artifacts to Plans. 1 could not be moved.");
        expect(await files()).toEqual([
            "Orchard/Bean rows.html",
            "Plans/Kale.html",
            "Plans/Rain chart.html",
        ]);
        undo();
        await vi.waitFor(async () =>
            expect(await files()).toEqual([
                "Orchard/Bean rows.html",
                "Orchard/Kale.html",
                "Orchard/Rain chart.html",
            ]),
        );
    });

    it("does not let one file take the place of another with the same name", async () => {
        file("Shed/Rain chart.html", "other");

        await actions.moveAll(REPO, [rain, entry("Shed/Rain chart.html")], "Plans");

        expect(message()).toBe("Moved 1 artifact to Plans. 1 stayed because the name is in use.");
        expect(await files()).toContain("Plans/Rain chart.html");
        expect(await files()).toContain("Shed/Rain chart.html");
    });

    it("leaves a name that the folder has already", async () => {
        file("Plans/rain chart.html", "kept");

        await actions.moveAll(REPO, [rain], "Plans");

        expect(message()).toBe("Plans has a file with this name already. Nothing was moved.");
        expect(await files()).toContain("Orchard/Rain chart.html");
    });

    it("changes nothing when an open note does not save", async () => {
        vi.spyOn(world.services.flushes, "flushRepo").mockRejectedValue(new Error("no"));
        const rename = vi.spyOn(world.api, "renameEntry");
        const remove = vi.spyOn(world.api, "deleteEntry");

        await actions.moveAll(REPO, [rain, beans], "Plans");
        await actions.deleteAll(REPO, [rain, beans]);

        expect(rename).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
        expect(message()).toBe("Could not save. Nothing was changed.");
    });

    it("asks once before a delete and brings all back with one Undo", async () => {
        linkers();
        const done = actions.deleteAll(REPO, [rain, beans]);
        const open = await question();

        expect(open.title).toBe("Delete 2 artifacts?");
        expect(open.body).toBe(
            "3 notes link to them. Their text stays, but those links will open nothing. " +
                "You can bring the artifacts back for 30 days.",
        );
        expect(open.action).toBe("Delete 2 artifacts");
        expect(open.cancel).toBe("Keep them");
        open.answer(true, "");
        await done;

        expect(await files()).toEqual(["Shed/One.md", "Shed/Three.md", "Shed/Two.md"]);
        expect(message()).toBe("Deleted 2 artifacts");
        undo();
        await vi.waitFor(async () => expect(await files()).toContain(rain.path));
        expect(await files()).toContain(beans.path);
    });

    it("counts the files of a set in the question", async () => {
        const icons = ["a", "b", "c"].map((name) => `Orchard/Icons/${name}.html`);
        icons.forEach((path) => file(path));
        const remove = vi.spyOn(world.api, "deleteEntry").mockResolvedValue({
            id: "one",
            path: "",
            deleted_ms: 0,
            size: 0,
        });

        const done = actions.deleteAll(REPO, [entry("Orchard/Icons", "Folder"), rain]);
        const open = await question();
        expect(open.title).toBe("Delete 2 artifacts (4 files)?");
        expect(open.body).toBe("You can bring the artifacts back for 30 days.");
        open.answer(true, "");
        await done;

        expect(remove.mock.calls.map((call) => call[1])).toEqual(["Orchard/Icons", rain.path]);
    });

    it("deletes the others when one fails", async () => {
        const remove = world.api.deleteEntry.bind(world.api);
        vi.spyOn(world.api, "deleteEntry").mockImplementation(async (repo, path) => {
            if (path === rain.path) throw "locked";
            return remove(repo, path);
        });
        const done = actions.deleteAll(REPO, [rain, beans]);
        await answer(true);
        await done;

        expect(message()).toBe("Deleted 1 artifact. 1 could not be deleted.");
        expect(await files()).toEqual([rain.path]);
        undo();
        await vi.waitFor(async () => expect(await files()).toContain(beans.path));
    });

    const text = async (path: string) => (await world.api.openDocument(REPO, path)).text;

    it("moves the files that can move, and says why the others stay", async () => {
        file("Plans/Bean rows.html", "kept");
        const kale = entry("Orchard/Kale.html");
        file(kale.path);
        file("Shed/One.md", "[[Orchard/Rain chart.html]]");

        await actions.moveAll(REPO, [rain, beans, kale], "Plans");

        expect(message()).toBe(
            "Moved 2 artifacts to Plans. 1 note links to them, and its links are updated. " +
                "1 stayed because the name is in use.",
        );
    });

    it("does not reserve a name for a file that cannot be moved", async () => {
        file("Shed/Rain chart.html", "other");
        const preview = world.api.renamePreview.bind(world.api);
        vi.spyOn(world.api, "renamePreview").mockImplementation(async (repo, from, to) => {
            if (from === rain.path) throw "locked";
            return preview(repo, from, to);
        });

        await actions.moveAll(REPO, [rain, entry("Shed/Rain chart.html")], "Plans");

        expect(message()).toBe("Moved 1 artifact to Plans. 1 could not be moved.");
        expect(await files()).toContain("Plans/Rain chart.html");
    });

    it("updates the links of a move of several, and Undo puts them back", async () => {
        const links = "![[Orchard/Rain chart.html]] [[Orchard/Bean rows.html]]";
        file("Shed/One.md", links);

        await actions.moveAll(REPO, [rain, beans], "Plans");
        expect(await text("Shed/One.md")).toBe(
            "![[Plans/Rain chart.html]] [[Plans/Bean rows.html]]",
        );

        undo();
        await vi.waitFor(async () => expect(await text("Shed/One.md")).toBe(links));
    });

    it("moves a set with its files, and Undo brings it back", async () => {
        file("Orchard/Icons/a.html");
        file("Orchard/Icons/Herbs/b.html");
        file("Shed/One.md", "[[Orchard/Icons/a.html]]");

        await actions.moveAll(REPO, [entry("Orchard/Icons", "Folder")], "Plans");

        expect(await files()).toContain("Plans/Icons/Herbs/b.html");
        expect(await text("Shed/One.md")).toBe("[[Plans/Icons/a.html]]");
        undo();
        await vi.waitFor(async () => expect(await files()).toContain("Orchard/Icons/Herbs/b.html"));
    });

    it("counts each unread note once and says nothing about no notes", async () => {
        const preview = world.api.renamePreview.bind(world.api);
        const unread = [{ path: "Shed/Locked.md" }] as never;
        vi.spyOn(world.api, "renamePreview").mockImplementation(async (repo, from, to) => ({
            ...(await preview(repo, from, to)),
            unread,
        }));
        const words =
            "Folium cannot read these notes, so their links stay as they are: Shed/Locked.md";

        const first = actions.moveAll(REPO, [rain, beans], "Plans");
        const open = await question();
        expect(open.body).toBe(words);
        open.answer(false, "");
        await first;

        file("Shed/One.md", "[[Rain chart.html]] [[Bean rows.html]]");
        const second = actions.moveAll(REPO, [rain, beans], "Plans");
        const next = await question();
        expect(next.body).toBe(`1 note links to them. ${words}`);
        next.answer(true, "");
        await second;

        world.services.overlays.store.dismiss();
        undo();
        const back = await question();
        expect(back.title).toBe("Undo anyway?");
        expect(back.body).toBe(`1 note links to them. ${words}`);
        back.answer(false, "");
    });

    it("names the notes and other files that go with a set", async () => {
        file("Orchard/Icons/a.html");
        file("Orchard/Icons/b.html");
        file("Orchard/Icons/Read me.md");
        file("Orchard/Icons/list.txt");

        const done = actions.deleteAll(REPO, [entry("Orchard/Icons", "Folder"), rain]);
        const open = await question();

        expect(open.title).toBe(
            "Delete 2 artifacts (5 files, 1 of them a note, 1 of them another file)?",
        );
        open.answer(false, "");
        await done;
    });

    it("says how many files came back under another name", async () => {
        const done = actions.deleteAll(REPO, [rain, beans]);
        await answer(true);
        await done;
        file(rain.path, "a newer one");

        undo();

        await vi.waitFor(() => expect(message()).toBe("1 file came back under another name."));
    });
});
