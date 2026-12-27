import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FileActions } from "../../js/app/FileActions";
import { AppStore } from "../../js/app/services/AppStore";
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
        const store = await AppStore.load();
        await store.delete("browser-warned");
        world = new World();
        actions = new FileActions(world.services);
        world.api.changeOnDisk(REPO, "Pots/Clay.md", "Red.\n");
        world.api.changeOnDisk(REPO, "Pots/Shed.md", "See [[Clay]].\n");
        await world.services.tree.load(REPO);
        document.querySelector(".folium-toast")?.remove();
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

    it("warns before the first page opens in the browser, and not again", async () => {
        const open = vi.spyOn(world.api, "openExternal");
        const first = actions.openInBrowser(REPO, "page.html");
        const asked = await question();
        expect(asked.body).toBe("In your browser, this page can use the internet.");
        expect(open).not.toHaveBeenCalled();
        asked.answer(true, "");
        await first;
        await actions.openInBrowser(REPO, "page.html");
        expect(open).toHaveBeenCalledTimes(2);
    });
});
