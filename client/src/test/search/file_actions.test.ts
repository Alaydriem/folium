import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FileActions } from "../../js/app/FileActions";
import type { QuestionState } from "../../js/app/overlay/QuestionState";
import type { TreeEntry } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;

const entry = (path: string): TreeEntry => ({
    path,
    name: path.slice(path.lastIndexOf("/") + 1),
    kind: "Note",
    modified_ms: 0,
    note_count: 0,
    ignored: false,
});

describe("file actions", () => {
    let world: World;
    let actions: FileActions;

    const question = () =>
        vi.waitFor(() => {
            const open = get(world.services.overlays.store.question);
            expect(open).not.toBeNull();
            return open as QuestionState;
        });
    const paths = async () => (await world.api.listTree(REPO)).map((one) => one.path);
    const toast = () => document.querySelector(".folium-toast");
    const undo = () => toast()!.querySelector("button")!.click();

    beforeEach(async () => {
        await World.clear();
        world = new World();
        actions = new FileActions(world.services);
        world.api.changeOnDisk(REPO, "Pots/Clay.md", "Red.\n");
        world.api.changeOnDisk(REPO, "Pots/Shed.md", "See [[Clay]].\n");
        await world.services.tree.load(REPO);
        document.querySelector(".folium-toast")?.remove();
    });

    it("tells of a pin that a hidden notebook does not show yet", async () => {
        await actions.setPin(REPO, "Pots/Clay.md", true);
        expect(toast()).toBeNull();

        await world.services.shown.toggle(REPO);
        await actions.setPin(REPO, "Pots/Clay.md", false);
        expect(toast()).toBeNull();
        await actions.setPin(REPO, "Pots/Shed.md", true);
        expect(toast()).toHaveTextContent("Pinned. It shows when the notebook is shown.");
    });

    it("starts no rename, move or delete when a save fails", async () => {
        world.services.flushes.register(
            () => ({ tabId: "t", repoId: REPO }),
            () => Promise.reject(new Error("disk full")),
        );
        const calls = [
            vi.spyOn(world.api, "renamePreview"),
            vi.spyOn(world.api, "renameEntry"),
            vi.spyOn(world.api, "deleteEntry"),
        ];
        await actions.rename(REPO, entry("Pots/Clay.md"));
        await actions.move(REPO, "Pots/Clay.md", null);
        await actions.delete(REPO, entry("Pots/Clay.md"));
        calls.forEach((call) => expect(call).not.toHaveBeenCalled());
        expect(get(world.services.overlays.store.question)).toBeNull();
        expect(toast()).toHaveTextContent("Could not save. Nothing was changed.");
    });

    it("says how many notes link to a note before it renames it, and can undo", async () => {
        const done = actions.rename(REPO, entry("Pots/Clay.md"));
        const asked = await question();
        expect(asked.body).toBe("1 note links to it. Folium updates those links for you.");
        expect(asked.value).toBe("Clay");
        expect(await paths()).toContain("Pots/Clay.md");
        asked.answer(true, "Stone");
        await done;
        expect(await paths()).toContain("Pots/Stone.md");
        undo();
        await vi.waitFor(async () => expect(await paths()).toContain("Pots/Clay.md"));
    });

    it("renames without a question and counts the links", async () => {
        expect(await actions.renameTo(REPO, "Pots/Clay.md", "Stone")).toBe(true);
        expect(get(world.services.overlays.store.question)).toBeNull();
        expect(await paths()).toContain("Pots/Stone.md");
        expect(toast()).toHaveTextContent("Renamed to Stone. 1 link updated.");
        undo();
        await vi.waitFor(async () => expect(await paths()).toContain("Pots/Clay.md"));

        world.api.changeOnDisk(REPO, "Pots/Shed.md", "[[Clay]] [[Clay]] [[Clay]]\n");
        await actions.renameTo(REPO, "Pots/Clay.md", "Loam");
        expect(toast()).toHaveTextContent("Renamed to Loam. 3 links updated.");
        await actions.renameTo(REPO, "Pots/Shed.md", "Hut");
        expect(toast()!.firstChild).toHaveTextContent(/^Renamed to Hut\.$/);
    });

    it.each([
        ["a/b", "A name cannot hold a slash."],
        ["a\\b", "A name cannot hold a slash."],
        [".x", "A name cannot start with a dot."],
        ["Shed", "This folder already has a note with that name."],
        ["sHED", "This folder already has a note with that name."],
    ])("refuses %j and changes nothing", async (name, message) => {
        const rename = vi.spyOn(world.api, "renameEntry");
        expect(await actions.renameTo(REPO, "Pots/Clay.md", name)).toBe(false);
        expect(toast()).toHaveTextContent(message);
        expect(rename).not.toHaveBeenCalled();
    });

    it("takes a change of only capital letters", async () => {
        expect(await actions.renameTo(REPO, "Pots/Clay.md", "clay")).toBe(true);
        expect(await paths()).toContain("Pots/clay.md");
    });

    it("keeps the name when the disk refuses the new one", async () => {
        vi.spyOn(world.api, "renameEntry").mockRejectedValue("Pots/CON.md is no name");
        expect(await actions.renameTo(REPO, "Pots/Clay.md", "CON")).toBe(false);
        expect(toast()).toHaveTextContent("Could not rename Clay.");
        expect(warn).toHaveBeenLastCalledWith("a file action failed", { repo_id: REPO });
        expect(await paths()).toContain("Pots/Clay.md");
    });

    it("asks before it renames past a note that cannot be read", async () => {
        vi.spyOn(world.api, "renamePreview").mockImplementation(async (_, from, to) => ({
            from,
            to,
            notes: 0,
            links: 0,
            others: [],
            locked: [],
            unread: [{ path: "Pots/Shed.md", reason: "not text" }],
        }));
        const rename = vi.spyOn(world.api, "renameEntry");
        const done = actions.rename(REPO, entry("Pots/Clay.md"));
        (await question()).answer(true, "Stone");
        await vi.waitFor(async () => expect((await question()).body).toContain("Pots/Shed.md"));
        (await question()).answer(false, "");
        await done;
        expect(rename).not.toHaveBeenCalled();
    });

    it("says what a delete does, and brings the note back", async () => {
        const done = actions.delete(REPO, entry("Pots/Clay.md"));
        const asked = await question();
        expect(asked.title).toBe("Delete Clay?");
        expect(asked.body).toBe(
            "1 note links to it. Its text stays, but that link will open nothing. " +
                "You can bring the note back for 30 days.",
        );
        asked.answer(true, "");
        await done;
        expect(await paths()).not.toContain("Pots/Clay.md");
        undo();
        await vi.waitFor(async () => expect(await paths()).toContain("Pots/Clay.md"));
    });

    describe("a move", () => {
        const text = async (path: string) => (await world.api.openDocument(REPO, path)).text;
        const file = (path: string, body = "") => world.api.changeOnDisk(REPO, path, body);
        const said = () => toast()!.firstChild!.textContent!.trim();
        const asked = () => get(world.services.overlays.store.question);
        const uses = () => world.services.folderUses.last(REPO);
        const linkers = [1, 2, 3, 4, 5, 6, 7].map((one) => `Beds/Bed ${one}.md`);

        beforeEach(async () => {
            file("Beds/Water plan.md", "Water early.\n");
            file("Plants/Climbers/Peas.md");
            await world.services.tree.load(REPO);
        });

        const unreadable = () => {
            const preview = world.api.renamePreview.bind(world.api);
            vi.spyOn(world.api, "renamePreview").mockImplementation(async (repo, from, to) => ({
                ...(await preview(repo, from, to)),
                unread: [{ path: "Beds/Locked.md", reason: "not text" }],
            }));
        };

        it("a_move_with_links_asks_nothing", async () => {
            linkers.forEach((path) => file(path, "[[Beds/Water plan]]\n"));

            const moved = await actions.move(REPO, "Beds/Water plan.md", "Plants/Climbers");

            expect(moved).toBe(true);
            expect(asked()).toBeNull();
            expect(await paths()).toContain("Plants/Climbers/Water plan.md");
            expect(said()).toBe(
                "Moved to Climbers. 7 notes link to it, and their links are updated.",
            );
            expect(toast()!.querySelector("button")).toHaveTextContent("Undo");
            expect(uses()).toEqual(["Plants/Climbers"]);
        });

        it("changes nothing when a read-only note links to the file, and names it", async () => {
            file("Beds/Bed 1.md", "[[Beds/Water plan]]\n");
            const preview = world.api.renamePreview.bind(world.api);
            vi.spyOn(world.api, "renamePreview").mockImplementation(async (repo, from, to) => ({
                ...(await preview(repo, from, to)),
                unread: [{ path: "Beds/Locked.md", reason: "not text" }],
                locked: ["Beds/Bed 1.md"],
            }));
            const rename = vi.spyOn(world.api, "renameEntry");
            const why = "Bed 1 is read-only and links to this file, so nothing was moved.";

            expect(await actions.move(REPO, "Beds/Water plan.md", "Plants/Climbers")).toBe(false);
            expect(said()).toBe(why);
            toast()!.remove();
            expect(await actions.renameTo(REPO, "Beds/Water plan.md", "Watering")).toBe(false);
            expect(said()).toBe(
                "Bed 1 is read-only and links to this file, so nothing was changed.",
            );

            expect(asked()).toBeNull();
            expect(rename).not.toHaveBeenCalled();
            expect(await paths()).toContain("Beds/Water plan.md");
            expect(uses()).toEqual([]);
        });

        const locks = (...locked: string[]) => {
            const preview = world.api.renamePreview.bind(world.api);
            vi.spyOn(world.api, "renamePreview").mockImplementation(async (repo, from, to) => ({
                ...(await preview(repo, from, to)),
                locked,
            }));
        };

        it.each([
            ["Beds/Water plan.md", "Beds/Water plan.md", "Water plan"],
            ["Beds", "Beds/Mint.md", "Mint"],
        ])("says of a locked note that moves with %s that its own links change", async (...of) => {
            const [from, locked, name] = of;
            locks(locked);
            const rename = vi.spyOn(world.api, "renameEntry");

            expect(await actions.move(REPO, from, "Plants/Climbers")).toBe(false);

            expect(said()).toBe(
                `${name} is read-only and its own links would change, so nothing was moved.`,
            );
            expect(rename).not.toHaveBeenCalled();
        });

        it("names a locked note that stays before one that moves", async () => {
            locks("Beds/Water plan.md", "Plants/Climbers/Peas.md");

            await actions.move(REPO, "Beds/Water plan.md", null);

            expect(said()).toBe("Peas is read-only and links to this file, so nothing was moved.");
        });

        it.each([
            ["Beds/Bed 1.md", "Bed 1 is read-only and links to this file, so nothing was moved."],
            [
                "Plants/Climbers/Peas.md",
                "Peas is read-only and its own links would change, so nothing was moved.",
            ],
        ])("moves none of several when %s is locked, and names it", async (locked, why) => {
            file("Beds/Bed 1.md", "[[Beds/Water plan]]\n");
            await world.services.tree.load(REPO);
            locks(locked);
            const rename = vi.spyOn(world.api, "renameEntry");
            const both = [entry("Beds/Water plan.md"), entry("Plants/Climbers/Peas.md")];

            expect(await actions.moveAll(REPO, both, null)).toBe(false);

            expect(said()).toBe(why);
            expect(rename).not.toHaveBeenCalled();
        });

        it("names one linking note, the top of the notebook, or no link at all", async () => {
            file("Beds/Bed 1.md", "[[Beds/Water plan]]\n");
            await actions.move(REPO, "Beds/Water plan.md", null);
            expect(said()).toBe(
                "Moved to the top of the notebook. 1 note links to it, and its links are updated.",
            );
            await actions.move(REPO, "Plants/Climbers/Peas.md", "Beds");
            expect(said()).toBe("Moved to Beds.");
        });

        it("Undo brings the file and the links back, and a folder that was made stays", async () => {
            file("Beds/Bed 1.md", "[[Beds/Water plan]]\n");
            const water = entry("Beds/Water plan.md");

            expect(await actions.moveToNew(REPO, [water], "Seedlings")).toBe(true);
            expect(await text("Beds/Bed 1.md")).toBe("[[Seedlings/Water plan]]\n");
            undo();

            await vi.waitFor(async () =>
                expect(await text("Beds/Bed 1.md")).toBe("[[Beds/Water plan]]\n"),
            );
            expect(await paths()).toContain("Beds/Water plan.md");
            expect(await paths()).toContain("Seedlings");
        });

        it("a_move_asks_when_a_note_cannot_be_changed", async () => {
            unreadable();
            const rename = vi.spyOn(world.api, "renameEntry");

            const moved = actions.move(REPO, "Beds/Water plan.md", "Plants");
            const open = await question();
            expect(open.body).toContain("Beds/Locked.md");
            open.answer(false, "");

            expect(await moved).toBe(false);
            expect(rename).not.toHaveBeenCalled();
            expect(uses()).toEqual([]);
        });

        it.each([
            ["Plants/Climbers/Water plan.md", "Plants/Climbers", "Climbers has a file"],
            ["Plants/Climbers/WATER PLAN.md", "Plants/Climbers", "Climbers has a file"],
            ["Plants/water plan.md/x.md", "Plants", "Plants has a folder"],
            ["water plan.md", null, "The top of the notebook has a file"],
        ])("a_name_in_use_moves_nothing: %s", async (there, folder, start) => {
            file(there, "kept");
            const rename = vi.spyOn(world.api, "renameEntry");

            expect(await actions.move(REPO, "Beds/Water plan.md", folder)).toBe(false);

            expect(said()).toBe(`${start} with this name already. Nothing was moved.`);
            expect(toast()!.querySelector("button")).toBeNull();
            expect(rename).not.toHaveBeenCalled();
        });

        it("a_folder_that_is_gone_moves_nothing", async () => {
            const rename = vi.spyOn(world.api, "renameEntry");
            await world.api.deleteEntry(REPO, "Plants/Climbers/Peas.md");

            expect(await actions.move(REPO, "Beds/Water plan.md", "Plants/Climbers")).toBe(false);
            expect(said()).toBe("This folder is not there any more. Nothing was moved.");
            const water = entry("Beds/Water plan.md");
            expect(await actions.moveAll(REPO, [water], "Plants/Climbers")).toBe(false);
            expect(said()).toBe("This folder is not there any more. Nothing was moved.");
            expect(rename).not.toHaveBeenCalled();
        });

        it("moves nothing when the folder goes while the question is open", async () => {
            unreadable();
            const rename = vi.spyOn(world.api, "renameEntry");

            const moved = actions.move(REPO, "Beds/Water plan.md", "Plants/Climbers");
            const open = await question();
            await world.api.deleteEntry(REPO, "Plants/Climbers/Peas.md");
            open.answer(true, "");

            expect(await moved).toBe(false);
            expect(said()).toBe("This folder is not there any more. Nothing was moved.");
            expect(rename).not.toHaveBeenCalled();
        });

        it("a_new_folder_uses_what_is_there", async () => {
            const make = vi.spyOn(world.api, "createFolder");
            const water = entry("Beds/Water plan.md");

            expect(await actions.moveToNew(REPO, [water], "plants/Seedlings")).toBe(true);

            expect(make.mock.calls).toEqual([[REPO, "Plants", "Seedlings"]]);
            expect(await paths()).toContain("Plants/Seedlings/Water plan.md");
            expect(said()).toBe("Moved to Seedlings.");
            expect(uses()).toEqual(["Plants/Seedlings"]);
        });

        it("moves into a folder that is there in other letters, and makes none", async () => {
            const make = vi.spyOn(world.api, "createFolder");

            await actions.moveToNew(REPO, [entry("Beds/Water plan.md")], "PLANTS/climbers");

            expect(make).not.toHaveBeenCalled();
            expect(await paths()).toContain("Plants/Climbers/Water plan.md");
        });

        it.each([
            [".seed", "A folder name cannot start with a dot."],
            ["Herbs/CON", "A folder cannot have the name CON."],
            ["Herbs/a?b", 'A folder name cannot hold \\ : * ? " < > or |.'],
            ["Herbs/seed.", "A folder name cannot end with a dot."],
            [" / ", "A name cannot be empty."],
        ])("a_new_folder_uses_what_is_there: %j makes nothing", async (typed, why) => {
            const make = vi.spyOn(world.api, "createFolder");
            const rename = vi.spyOn(world.api, "renameEntry");

            const water = entry("Beds/Water plan.md");
            expect(await actions.moveToNew(REPO, [water], typed)).toBe(false);

            expect(said()).toBe(`${why} Nothing was moved.`);
            expect(make).not.toHaveBeenCalled();
            expect(rename).not.toHaveBeenCalled();
        });

        it("makes no folder when the person keeps the note where it is", async () => {
            unreadable();
            const make = vi.spyOn(world.api, "createFolder");

            const moved = actions.moveToNew(REPO, [entry("Beds/Water plan.md")], "Herbs");
            (await question()).answer(false, "");

            expect(await moved).toBe(false);
            expect(make).not.toHaveBeenCalled();
        });

        it("moves several into a new folder, and records it", async () => {
            file("Beds/Mint.md");
            const both = [entry("Beds/Water plan.md"), entry("Beds/Mint.md")];

            expect(await actions.moveToNew(REPO, both, "Herbs")).toBe(true);

            expect(asked()).toBeNull();
            expect(await paths()).toContain("Herbs/Mint.md");
            expect(await paths()).toContain("Herbs/Water plan.md");
            expect(said()).toBe("Moved 2 artifacts to Herbs.");
            expect(uses()).toEqual(["Herbs"]);
        });

        const held = (...held: string[]) => ({ shown: () => true, paths: () => held });
        const three = () => {
            file("Beds/Mint.md");
            file("Beds/Sage.md");
            return ["Water plan", "Mint", "Sage"].map((name) => entry(`Beds/${name}.md`));
        };

        it("says nothing about a link that needs no change", async () => {
            file("Beds/Mint.md");
            file("Beds/Bed 1.md", "[[Water plan]] [[Mint]]\n");

            await actions.move(REPO, "Beds/Water plan.md", "Plants/Climbers");
            expect(said()).toBe("Moved to Climbers.");
            await actions.moveAll(REPO, [entry("Beds/Mint.md")], "Plants/Climbers");
            expect(said()).toBe("Moved to Climbers.");
        });

        it("counts no note that moves too", async () => {
            file("Plants/Climbers/Beans.md", "[[Plants/Climbers/Peas]]\n");
            file("Beds/Mint.md", "[[Beds/Water plan]]\n");
            // Stays, so that the folder is still there when both have left.
            file("Beds/Rows.md");
            await world.services.tree.load(REPO);

            const both = [entry("Beds/Water plan.md"), entry("Beds/Mint.md")];
            await actions.moveAll(REPO, both, "Plants");
            expect(said()).toBe("Moved 2 artifacts to Plants.");
            await actions.move(REPO, "Plants/Climbers", "Beds");
            expect(said()).toBe("Moved to Beds.");
        });

        it("says one held file as any other", async () => {
            const water = entry("Beds/Water plan.md");

            await actions.moveAll(REPO, [water], "Plants", held(water.path));

            expect(said()).toBe("Moved to Plants.");
        });

        it("says where several went, and how many notes link to them", async () => {
            const all = three();
            linkers.forEach((path) => file(path, "[[Beds/Water plan]] [[Beds/Mint]]\n"));

            await actions.moveAll(REPO, all, "Plants/Climbers");

            expect(said()).toBe(
                "Moved 3 artifacts to Climbers. " +
                    "7 notes link to them, and their links are updated.",
            );
        });

        it("counts only the notes of the files that moved, one of several at the top", async () => {
            const all = three();
            file("Beds/Bed 1.md", "[[Beds/Water plan]]\n");
            file("Beds/Bed 2.md", "[[Beds/Sage]]\n");
            file("Sage.md", "kept");

            await actions.moveAll(REPO, all, null);

            expect(said()).toBe(
                "Moved 2 artifacts to the top of the notebook. " +
                    "1 note links to them, and its links are updated. " +
                    "1 stayed because the name is in use.",
            );
        });

        it("uses a folder that another made while the question was open", async () => {
            unreadable();
            const make = vi.spyOn(world.api, "createFolder");
            const moved = actions.moveToNew(REPO, [entry("Beds/Water plan.md")], "Herbs");
            const first = await question();
            await world.api.createFolder(REPO, null, "herbs");

            first.answer(true, "");
            await vi.waitFor(async () => expect((await question()).id).not.toBe(first.id));
            (await question()).answer(true, "");

            expect(await moved).toBe(true);
            expect(make).toHaveBeenCalledTimes(1);
            expect(await paths()).toContain("herbs/Water plan.md");
            expect(uses()).toEqual(["herbs"]);
        });

        const notMade = "This folder could not be made. Nothing was moved.";

        it("makes no folder where a file got the name meanwhile", async () => {
            unreadable();
            const make = vi.spyOn(world.api, "createFolder");
            const rename = vi.spyOn(world.api, "renameEntry");
            const moved = actions.moveToNew(REPO, [entry("Beds/Water plan.md")], "Herbs");
            const open = await question();
            file("Herbs", "no folder");

            open.answer(true, "");

            expect(await moved).toBe(false);
            expect(said()).toBe(notMade);
            expect(make).not.toHaveBeenCalled();
            expect(rename).not.toHaveBeenCalled();
        });

        it.each([1, 2])("moves nothing when the folder gets another name: %i", async (count) => {
            vi.spyOn(world.api, "createFolder").mockResolvedValue("Herbs 2");
            const rename = vi.spyOn(world.api, "renameEntry");
            const remove = vi.spyOn(world.api, "deleteEntry");
            const some = three().slice(0, count);

            expect(await actions.moveToNew(REPO, some, "Herbs")).toBe(false);

            expect(said()).toBe(notMade);
            expect(rename).not.toHaveBeenCalled();
            expect(remove).not.toHaveBeenCalled();
            expect(uses()).toEqual([]);
        });
    });

    it("shows the files of a folder when the place of one that Folium cannot open is asked for", async () => {
        // A notebook whose files are not read yet, as for a pin.
        world = new World();
        world.api.changeOnDisk(REPO, "Sacks/box.zip", "");
        actions = new FileActions(world.services);

        await actions.openFolder(REPO, "Sacks/box.zip");

        expect(world.services.tree.others.shown(REPO, "Sacks")).toBe(true);
        expect(get(world.services.tree.marked)).toEqual({ repoId: REPO, path: "Sacks/box.zip" });
    });

    it("does not show them for the place of a note", async () => {
        world.api.changeOnDisk(REPO, "Pots/box.zip", "");

        await actions.openFolder(REPO, "Pots/Clay.md");

        expect(world.services.tree.others.shown(REPO, "Pots")).toBe(false);
    });

    const folder = (path: string): TreeEntry => ({ ...entry(path), kind: "Folder" });
    const titleFor = async (path: string) => {
        const done = actions.delete(REPO, folder(path));
        const asked = await question();
        asked.answer(false, "");
        await done;
        return asked.title;
    };

    it("says how many files of a folder are not shown before it deletes the folder", async () => {
        world.api.changeOnDisk(REPO, "Sacks/box.zip", "");
        expect(await titleFor("Sacks")).toBe("Delete Sacks (1 file not shown)?");

        world.api.changeOnDisk(REPO, "Sacks/Old/core.dat", "");
        expect(await titleFor("Sacks")).toBe("Delete Sacks (2 files not shown)?");
    });

    it("keeps the question of a folder whose files all show", async () => {
        expect(await titleFor("Pots")).toBe("Delete Pots?");

        world.api.changeOnDisk(REPO, "Sacks/box.zip", "");
        await world.services.tree.load(REPO);
        world.services.tree.others.toggle(REPO, "Sacks");
        expect(await titleFor("Sacks")).toBe("Delete Sacks?");
    });
});
