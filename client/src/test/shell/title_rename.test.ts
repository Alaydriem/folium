import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { FakeApi } from "../fake_api";
import { World } from "./world";

const REPO = FakeApi.REPO_ID;

describe("a rename in the note", () => {
    let world: World;

    const shown = () => document.querySelector<HTMLElement>(".screen:not([hidden])")!;
    const title = () => shown().querySelector<HTMLElement>("h1")!;
    const editor = () =>
        EditorView.findFromDOM(shown().querySelector<HTMLElement>(".cm-content")!)!;
    const paths = async () => (await world.api.listTree(REPO)).map((entry) => entry.path);
    const text = async (path: string) => (await world.api.openDocument(REPO, path)).text;
    const toast = () => document.querySelector<HTMLElement>(".folium-toast");

    const show = async (path: string) => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.tabs.open(world.note(path));
        await waitFor(() => expect(shown().querySelector(".cm-content")).not.toBeNull());
    };
    const type = async (name: string) => {
        title().focus();
        title().textContent = name;
        await fireEvent.input(title());
    };
    const enter = () => fireEvent.keyDown(title(), { key: "Enter" });

    beforeEach(async () => {
        await World.clear();
        document.querySelector(".folium-toast")?.remove();
        vi.spyOn(document, "hasFocus").mockReturnValue(true);
        world = new World();
        world.api.changeOnDisk(REPO, "Pots/Clay.md", "Red");
        world.api.changeOnDisk(REPO, "Pots/Shed.md", "See [[Clay]].");
    });

    afterEach(() => vi.restoreAllMocks());

    it("changes the file, the tab and the links, and goes on in the text", async () => {
        await show("Pots/Clay.md");
        await type("Stone");
        await enter();
        await screen.findByRole("tab", { name: /Stone/ });
        await waitFor(() => expect(title()).toHaveTextContent("Stone"));
        expect(await paths()).toContain("Pots/Stone.md");
        expect(await paths()).not.toContain("Pots/Clay.md");
        expect(await text("Pots/Shed.md")).toBe("See [[Stone]].");
        await waitFor(() => expect(editor().hasFocus).toBe(true));
    });

    it("keeps what is typed in the text while it runs", async () => {
        await show("Pots/Clay.md");
        const rename = world.api.renameEntry.bind(world.api);
        world.api.renameEntry = async (...of) => {
            const view = editor();
            view.dispatch({
                changes: { from: view.state.doc.length, insert: " and wet" },
                userEvent: "input.type",
            });
            return rename(...of);
        };
        await type("Stone");
        await enter();
        await screen.findByRole("tab", { name: /Stone/ });
        await world.services.flushes.flushAll();
        expect(await text("Pots/Stone.md")).toBe("Red and wet");
        expect(await paths()).not.toContain("Pots/Clay.md");
    });

    it("lets the person go to another note after a refused name", async () => {
        await show("Pots/Clay.md");
        await type("a/b");
        await fireEvent.blur(title());
        await world.services.tabs.open(world.note("Pots/Shed.md"));
        await waitFor(() => expect(title()).toHaveTextContent("Shed"));
        expect(toast()).toHaveTextContent("A name cannot hold a slash.");
        expect(await paths()).toContain("Pots/Clay.md");
    });

    it("lets the tab close after a refused name", async () => {
        await show("Pots/Clay.md");
        await type("a/b");
        await fireEvent.keyDown(window, { key: "w", ctrlKey: true });
        await waitFor(() => expect(screen.queryAllByRole("tab")).toHaveLength(0));
        expect(toast()).toHaveTextContent("A name cannot hold a slash.");
        expect(await paths()).toContain("Pots/Clay.md");
    });

    it("runs when another tab comes in front", async () => {
        await show("Pots/Clay.md");
        await type("Stone");
        await world.services.tabs.open(world.note("Pots/Shed.md"), { newTab: true });
        await waitFor(async () => expect(await paths()).toContain("Pots/Stone.md"));
        expect(title()).toHaveTextContent("Shed");
    });

    it("is not there for a note that is read only", async () => {
        const open = world.api.openDocument.bind(world.api);
        world.api.openDocument = async (repo, note) => ({
            ...(await open(repo, note)),
            read_only: "This note cannot be changed.",
        });
        await show("Pots/Clay.md");
        expect(title()).toHaveTextContent("Clay");
        expect(title()).not.toHaveAttribute("contenteditable");
    });

    it("is offered when the heading that was the name gets other words", async () => {
        world.api.changeOnDisk(REPO, "Pots/Rows.md", "# Rows\nPeas");
        await show("Pots/Rows.md");
        const view = editor();
        view.dispatch({ changes: { from: 2, to: 6, insert: "Rose beds" }, userEvent: "input" });
        view.dispatch({ selection: { anchor: view.state.doc.length } });
        await waitFor(() =>
            expect(toast()).toHaveTextContent("Rename the file to Rose beds too?Rename"),
        );
        expect(await paths()).toContain("Pots/Rows.md");
        toast()!.querySelector("button")!.click();
        await waitFor(async () => expect(await paths()).toContain("Pots/Rose beds.md"));
        await screen.findByRole("tab", { name: /Rose beds/ });
        await waitFor(() => expect(shown().querySelector(".cm-content")).not.toBeNull());
        expect(await text("Pots/Rose beds.md")).toBe("# Rose beds\nPeas");
        expect(shown().querySelector("h1")).toBeNull();
    });
});
