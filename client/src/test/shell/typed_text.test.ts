import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { FileActions } from "../../js/app/FileActions";
import { FakeApi } from "../fake_api";
import { World } from "./world";

const REPO = FakeApi.REPO_ID;

describe("typed text", () => {
    let world: World;
    let actions: FileActions;

    const editors = () =>
        Array.from(document.querySelectorAll<HTMLElement>(".cm-content")).map((content) =>
            EditorView.findFromDOM(content)!,
        );
    const type = (insert: string) => {
        const [view] = editors();
        view.dispatch({
            changes: { from: view.state.doc.length, insert },
            userEvent: "input.type",
        });
    };
    const text = async (path: string) => (await world.api.openDocument(REPO, path)).text;
    const paths = async () => (await world.api.listTree(REPO)).map((entry) => entry.path);
    const gone = () => screen.queryByRole("heading", { name: /is gone$/ });
    // One turn of the event loop, in which the page draws and answers arrive.
    const turn = () => new Promise((resolve) => setTimeout(resolve, 0));

    // Holds the answer of the rename. The files have their new names when `after` runs.
    const slowRename = (after: () => Promise<void>) => {
        const rename = world.api.renameEntry.bind(world.api);
        world.api.renameEntry = async (repoId, from, to) => {
            type(" early");
            window.dispatchEvent(new Event("blur"));
            await turn();
            const done = await rename(repoId, from, to);
            await after();
            return done;
        };
    };

    const show = async (path: string) => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.tabs.open(world.note(path));
        await waitFor(() => expect(editors()).toHaveLength(1));
    };

    beforeEach(async () => {
        await World.clear();
        world = new World();
        actions = new FileActions(world.services);
        world.api.changeOnDisk(REPO, "Pots/Clay.md", "Red");
    });

    afterEach(() => vi.restoreAllMocks());

    it("stays in sight and goes to disk when the note is deleted from outside", async () => {
        await show("Pots/Clay.md");
        type(" and wet");
        await world.api.deleteEntry(REPO, "Pots/Clay.md");
        await turn();
        await turn();
        expect(gone()).toBeNull();
        window.dispatchEvent(new Event("blur"));
        await waitFor(async () => expect(await text("Pots/Clay.md")).toBe("Red and wet"));
        await turn();
        expect(gone()).toBeNull();
        expect(editors()[0].state.doc.toString()).toBe("Red and wet");
        expect(screen.getByText(/It is back, because you typed in it/)).toBeVisible();
        await world.api.deleteEntry(REPO, "Pots/Clay.md");
        await waitFor(() => expect(gone()).toBeInTheDocument());
    });

    it("lets Ctrl+W close the tab of a note that is gone, and saves waiting words first", async () => {
        const close = () => fireEvent.keyDown(window, { key: "w", ctrlKey: true });
        await show("Pots/Clay.md");
        await world.api.deleteEntry(REPO, "Pots/Clay.md");
        await waitFor(() => expect(gone()).toBeInTheDocument());
        await close();
        await waitFor(() => expect(screen.queryAllByRole("tab")).toHaveLength(0));
        expect(await paths()).not.toContain("Pots/Clay.md");

        world.api.changeOnDisk(REPO, "Pots/Clay.md", "Red");
        await world.services.tabs.open(world.note("Pots/Clay.md"));
        await waitFor(() => expect(editors()).toHaveLength(1));
        type(" and wet");
        await world.api.deleteEntry(REPO, "Pots/Clay.md");
        await close();
        await waitFor(() => expect(screen.queryAllByRole("tab")).toHaveLength(0));
        expect(await text("Pots/Clay.md")).toBe("Red and wet");
    });

    it("follows a note that Folium moves while the person types", async () => {
        world.api.changeOnDisk(REPO, "Shelf/Paint.md", "Blue");
        await show("Pots/Clay.md");
        slowRename(async () => {
            type(" late");
            window.dispatchEvent(new Event("blur"));
            await turn();
            expect(gone()).toBeNull();
            type(" last");
        });
        await actions.move(REPO, "Pots/Clay.md", "Shelf");
        type(" more");
        await waitFor(() => expect(editors()[0].state.doc.toString()).toContain("more"));
        await world.services.flushes.flushAll();
        expect(await text("Shelf/Clay.md")).toBe("Red early late last more");
        expect(editors()[0].state.doc.toString()).toBe("Red early late last more");
        expect(await paths()).not.toContain("Pots/Clay.md");
    });

    it("follows a note whose folder Folium renames, and keeps the cursor in it", async () => {
        // The page of the test tells of a new selection inside the call that sets it. No browser
        // does, and the editor refuses it.
        vi.spyOn(Selection.prototype, "collapse").mockImplementation(() => {});
        await show("Pots/Clay.md");
        editors()[0].focus();
        slowRename(async () => type(" late"));
        const folder = (await world.api.listTree(REPO)).find((entry) => entry.path === "Pots")!;
        const renamed = actions.rename(REPO, folder);
        await waitFor(() => expect(get(world.services.overlays.store.question)).not.toBeNull());
        get(world.services.overlays.store.question)!.answer(true, "Jars");
        editors()[0].focus();
        editors()[0].dispatch({ selection: { anchor: 2 } });
        await renamed;
        await turn();
        await world.services.flushes.flushAll();
        expect(await text("Jars/Clay.md")).toBe("Red early late");
        expect((await paths()).filter((path) => path.startsWith("Pots"))).toEqual([]);
        expect(editors()[0].hasFocus).toBe(true);
        expect(editors()[0].state.selection.main.anchor).toBe(2);
    });

    it("stays with the old name when the rename fails", async () => {
        world.api.changeOnDisk(REPO, "Shelf/Paint.md", "Blue");
        await show("Pots/Clay.md");
        world.api.renameEntry = async () => {
            type(" late");
            throw "the disk is full";
        };
        await actions.move(REPO, "Pots/Clay.md", "Shelf");
        await world.services.flushes.flushAll();
        expect(await text("Pots/Clay.md")).toBe("Red late");
        expect(await paths()).not.toContain("Shelf/Clay.md");
    });

    it("offers the text when the note closes and cannot be saved", async () => {
        await show("Pots/Clay.md");
        world.api.saveDocument = vi.fn().mockRejectedValue("the disk is full");
        type(" and wet");
        await world.services.tabs.keepRepos([]);
        expect(await screen.findByRole("button", { name: "Copy text" })).toBeVisible();
    });
});
