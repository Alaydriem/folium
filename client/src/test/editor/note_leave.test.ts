import { EditorView } from "@codemirror/view";
import { render, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { NoteLeave } from "../../js/app/editor/NoteLeave";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;

describe("NoteLeave", () => {
    let calls: string[];
    let leave: NoteLeave;
    const screen = {};
    const saved = async () => void calls.push("save");

    beforeEach(() => {
        calls = [];
        leave = new NoteLeave({ noteLeft: async (repo) => void calls.push(`left ${repo}`) });
    });

    it("saves and then says so, one time for each change", async () => {
        await leave.leave(screen, REPO, "Beds.md", saved);
        expect(calls).toEqual([]);
        leave.changed(REPO, "Beds.md");
        await leave.leave(screen, REPO, "Beds.md", saved);
        await leave.leave(screen, REPO, "Beds.md", saved);
        expect(calls).toEqual(["save", `left ${REPO}`]);
    });

    it("says nothing when the save fails, and says it after a save that works", async () => {
        leave.changed(REPO, "Beds.md");
        await leave.leave(screen, REPO, "Beds.md", () => Promise.reject("disk full"));
        expect(calls).toEqual([]);
        await leave.leave(screen, REPO, "Beds.md", saved);
        expect(calls).toEqual(["save", `left ${REPO}`]);
    });

    it("does not take a note as left that another screen shows, until the window hides", async () => {
        const other = {};
        leave.shows(other, REPO, "Beds.md");
        leave.changed(REPO, "Beds.md");
        await leave.leave(screen, REPO, "Beds.md", saved);
        expect(calls).toEqual(["save"]);
        await leave.leave(screen, REPO, "Beds.md", saved, true);
        expect(calls).toEqual(["save", "save", `left ${REPO}`]);
    });

    it("keeps the change of a note that got another name", async () => {
        leave.changed(REPO, "Beds.md");
        leave.moved(REPO, "Beds.md", "Plots.md");
        await leave.leave(screen, REPO, "Plots.md", saved);
        expect(calls).toEqual(["save", `left ${REPO}`]);
    });
});

describe("leaving a note", () => {
    let world: World;

    const editor = (at = 0) =>
        EditorView.findFromDOM(document.querySelectorAll<HTMLElement>(".cm-content")[at])!;
    const type = (insert: string) => {
        const view = editor();
        view.dispatch({
            changes: { from: view.state.doc.length, insert },
            userEvent: "input.type",
        });
    };
    const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
    const text = async (path: string) => (await world.api.openDocument(REPO, path)).text;
    const active = () => world.services.tabs.activeTab()!.id;

    const hide = () => {
        Object.defineProperty(document, "visibilityState", {
            value: "hidden",
            configurable: true,
        });
        document.dispatchEvent(new Event("visibilitychange"));
        Reflect.deleteProperty(document, "visibilityState");
    };

    beforeEach(async () => {
        await World.clear();
        world = new World();
        world.api.changeOnDisk(REPO, "Pots/Clay.md", "Red");
        world.api.changeOnDisk(REPO, "Pots/Tin.md", "Blue");
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.tabs.open(world.note("Pots/Clay.md"));
        await waitFor(() => expect(editor()).toBeTruthy());
    });

    it("is said when the tab closes, after the text is on disk", async () => {
        type(" and wet");
        await world.services.tabs.close(active());
        await waitFor(() => expect(world.api.notesLeft).toEqual([REPO]));
        expect(await text("Pots/Clay.md")).toBe("Red and wet");
    });

    it("is said when the tab shows another note", async () => {
        type(" and wet");
        await world.services.tabs.open(world.note("Pots/Tin.md"));
        await waitFor(() => expect(world.api.notesLeft).toEqual([REPO]));
    });

    it("is said when another tab comes before it, and only once", async () => {
        const first = active();
        type(" and wet");
        await world.services.tabs.open(world.note("Pots/Tin.md"), { newTab: true });
        await waitFor(() => expect(world.api.notesLeft).toEqual([REPO]));
        await world.services.tabs.select(first);
        await world.services.tabs.close(first);
        await settled();
        expect(world.api.notesLeft).toEqual([REPO]);
    });

    it("is not said for a note that was only read", async () => {
        await world.services.tabs.open(world.note("Pots/Tin.md"));
        await settled();
        expect(world.api.notesLeft).toEqual([]);
    });

    it("is said when the window hides, and not when it only loses the focus", async () => {
        type(" and wet");
        window.dispatchEvent(new Event("blur"));
        await waitFor(async () => expect(await text("Pots/Clay.md")).toBe("Red and wet"));
        await settled();
        expect(world.api.notesLeft).toEqual([]);
        hide();
        await waitFor(() => expect(world.api.notesLeft).toEqual([REPO]));
    });

    it("is not said while a second tab keeps the note on the screen", async () => {
        type(" and wet");
        await world.services.tabs.open(world.note("Pots/Clay.md"), { copy: true, newTab: true });
        await settled();
        expect(world.api.notesLeft).toEqual([]);
        await world.services.tabs.open(world.note("Pots/Tin.md"));
        await waitFor(() => expect(world.api.notesLeft).toEqual([REPO]));
    });
});
