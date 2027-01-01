import { EditorView } from "@codemirror/view";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { FileActions } from "../../js/app/FileActions";
import { TreeDrag } from "../../js/app/files/TreeDrag";
import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
import { NoteChangeManager } from "../../js/app/editor/NoteChangeManager";
import type { ToastAction } from "../../js/app/overlay/Toast";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "windows" }));

const REPO = FakeApi.REPO_ID;
const PATH = "Beds/Water plan.md";
const NOW_TEXT = "Water the mint daily.\n";
const OLD_TEXT = "Water the mint weekly.\n";

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("the change of one note", () => {
    let api: FakeApi;
    let calls: string[];
    let said: [string, ToastAction | undefined][];
    let saving: () => Promise<void>;
    let elsewhere: boolean;
    let made: NoteChangeManager[];

    const manager = async (repoId = REPO, path = PATH) => {
        const one = new NoteChangeManager(
            api,
            api.events,
            repoId,
            path,
            () => saving(),
            (message, action) => said.push([message, action]),
            () => elsewhere,
        );
        await one.start();
        made.push(one);
        return one;
    };

    beforeEach(() => {
        api = new FakeApi();
        api.changeOnDisk(REPO, PATH, NOW_TEXT);
        api.broughtText = OLD_TEXT;
        calls = [];
        said = [];
        elsewhere = false;
        made = [];
        saving = async () => void calls.push("save");
        const names = ["noteOpened", "noteRead", "bringBackReadText", "undoReadText"] as const;
        for (const name of names) {
            const real = api[name].bind(api) as (...args: unknown[]) => Promise<never>;
            vi.spyOn(api, name).mockImplementation((...args: unknown[]) => {
                calls.push(name);
                return real(...args);
            });
        }
    });

    afterEach(() => made.forEach((one) => one.cleanup()));

    const mark = () => api.noteChanges.set(PATH, { at_ms: 5 });
    const marked = () => api.events.emitNoteMarked({ repo_id: REPO, paths: [PATH] });

    const arrived = async () => {
        const one = await manager();
        one.arrive();
        await settled();
        return one;
    };

    const shown = async () => {
        mark();
        const one = await arrived();
        one.show();
        await waitFor(() => expect(get(one.text)).not.toBeNull());
        calls.length = 0;
        return one;
    };

    it("has a change only when the note has one", async () => {
        expect(get((await arrived()).change)).toBeNull();

        mark();
        expect(get((await arrived()).change)).toEqual({ at_ms: 5 });
    });

    it("asks for the mark when one is set, and not when the note is saved", async () => {
        const one = await arrived();
        mark();

        api.events.emitRepoChanged({ repo_id: REPO, paths: [PATH], source: "Saved" });
        api.events.emitRepoChanged({ repo_id: REPO, paths: [PATH], source: "Outside" });
        api.events.emitNoteMarked({ repo_id: REPO, paths: ["Beds/Other.md"] });
        await settled();
        expect(calls).toEqual(["noteOpened"]);
        expect(get(one.change)).toBeNull();

        marked();
        await waitFor(() => expect(get(one.change)).toEqual({ at_ms: 5 }));
    });

    it("finds its note in one event for many notes", async () => {
        const one = await arrived();
        mark();

        api.events.emitNoteMarked({ repo_id: REPO, paths: ["Beds/Other.md", PATH] });

        await waitFor(() => expect(get(one.change)).toEqual({ at_ms: 5 }));
    });

    it("asks for nothing for a file outside a notebook", async () => {
        const one = await manager("outside:1", "C:/samples/loose.md");
        one.arrive();
        await one.left();
        await settled();

        expect(calls).toEqual([]);
    });

    it("drops the answer for a note that was left in the meantime", async () => {
        mark();
        const one = await manager();

        one.arrive();
        await one.left();
        await settled();

        expect(get(one.change)).toBeNull();
    });

    it("saves the note and then says that it was read", async () => {
        const one = await arrived();
        calls.length = 0;

        await one.left();

        expect(calls).toEqual(["save", "noteRead"]);
    });

    it("does not say that a note was read that did not save", async () => {
        const one = await arrived();
        calls.length = 0;
        saving = () => Promise.reject(new Error("disk full"));

        await one.left();

        expect(calls).toEqual([]);
    });

    it("keeps the clock when Done cannot save the note", async () => {
        const one = await shown();
        saving = () => Promise.reject(new Error("disk full"));

        await one.done();
        await settled();

        expect(calls).not.toContain("noteRead");
        expect(get(one.showing)).toBe(false);
        expect(get(one.change)).toEqual({ at_ms: 5 });
    });

    it("keeps a change that came after the note was left", async () => {
        const one = await arrived();
        await one.left();
        mark();

        // The tab closes after the person looked at another one.
        await one.left();

        expect(api.noteChanges.has(PATH)).toBe(true);
    });

    it("is not left while another screen shows the note", async () => {
        const one = await arrived();
        calls.length = 0;
        elsewhere = true;

        await one.left();

        expect(calls).toEqual(["save"]);
    });

    it("ends with Done, also for another screen of the note", async () => {
        const one = await shown();
        const other = await arrived();

        await one.done();
        await settled();

        expect(calls.slice(0, 3)).toEqual(["noteOpened", "save", "noteRead"]);
        expect(get(one.text)).toBeNull();
        expect(get(one.change)).toBeNull();
        expect(get(other.change)).toBeNull();
    });

    it("reads the text again when the note changes while the change shows", async () => {
        const one = await shown();
        api.noteChangeVersion = { parts: [{ change: "Added", text: "Water the sage." }] };

        api.changeOnDisk(REPO, PATH, "Water the sage.");

        await waitFor(() => expect(get(one.text)).toEqual(api.noteChangeVersion));
    });

    it("takes the new time of a clock when the note changes again", async () => {
        mark();
        const one = await arrived();
        api.noteChanges.set(PATH, { at_ms: 9 });

        api.changeOnDisk(REPO, PATH, "Water the sage.");

        await waitFor(() => expect(get(one.change)).toEqual({ at_ms: 9 }));
    });

    it("takes the clock and its page away when the change is gone again", async () => {
        const one = await shown();
        api.noteChanges.delete(PATH);

        api.changeOnDisk(REPO, PATH, OLD_TEXT);

        await waitFor(() => expect(get(one.change)).toBeNull());
        expect(get(one.showing)).toBe(false);
        expect(get(one.failed)).toBe(false);
    });

    it("says that the change could not be read, and reads it again", async () => {
        mark();
        const one = await arrived();
        const text = vi.spyOn(api, "noteChangeText").mockRejectedValueOnce("damaged");

        one.show();
        await waitFor(() => expect(get(one.failed)).toBe(true));
        one.retry();
        await waitFor(() => expect(get(one.text)).not.toBeNull());

        expect(get(one.failed)).toBe(false);
        expect(text).toHaveBeenCalledTimes(2);
    });

    it("saves typed words first, brings the old text back and offers Undo", async () => {
        const one = await shown();

        await one.bringBack();

        expect(calls.slice(0, 2)).toEqual(["save", "bringBackReadText"]);
        expect(get(one.showing)).toBe(false);
        expect(get(one.change)).toBeNull();
        expect(said).toEqual([
            ["The old text is back.", { label: "Undo", run: expect.any(Function) }],
        ]);
        calls.length = 0;

        said[0][1]!.run();
        await waitFor(() => expect(calls).toContain("undoReadText"));
        await settled();

        expect(calls.slice(0, 2)).toEqual(["save", "undoReadText"]);
        expect((await api.openDocument(REPO, PATH)).text).toBe(NOW_TEXT);
        expect(get(one.change)).toBeNull();
    });

    it("keeps the newer words when Undo comes too late", async () => {
        const one = await shown();
        await one.bringBack();
        api.changeOnDisk(REPO, PATH, "Typed after it.");

        said[0][1]!.run();

        await waitFor(() =>
            expect(said[1]?.[0]).toBe("The note changed since, so it stays as it is."),
        );
        expect((await api.openDocument(REPO, PATH)).text).toBe("Typed after it.");
    });

    it("changes nothing when the old text cannot be brought back", async () => {
        const one = await shown();
        vi.spyOn(api, "bringBackReadText").mockRejectedValue("locked");

        await one.bringBack();

        expect(said).toEqual([["Could not bring the old text back.", undefined]]);
        expect(get(one.showing)).toBe(true);
        expect(get(one.change)).toEqual({ at_ms: 5 });
        expect((await api.openDocument(REPO, PATH)).text).toBe(NOW_TEXT);
    });

    it("brings nothing back when typed words cannot be saved", async () => {
        const one = await shown();
        saving = () => Promise.reject(new Error("disk full"));

        await one.bringBack();

        expect(said).toEqual([
            ["Could not save the note, so nothing was brought back.", undefined],
        ]);
        expect(calls).not.toContain("bringBackReadText");
        expect(get(one.showing)).toBe(true);
    });

    it("words the time as the app does", () => {
        const now = new Date(2027, 0, 10, 12, 0).getTime();
        const line = (...at: [number, number, number, number, number]) =>
            NoteChangeManager.line(new Date(...at).getTime(), now);

        expect(line(2027, 0, 10, 6, 40)).toBe("By another program, today 06:40");
        expect(line(2027, 0, 9, 6, 40)).toBe("By another program, yesterday 06:40");
        expect(line(2027, 0, 8, 6, 40)).toBe("By another program, 2 days ago");
        expect(line(2026, 5, 14, 6, 40)).toBe("By another program, 14 June 2026 06:40");
    });
});

describe("the clock of a note", () => {
    let world: World;
    let width: number;

    const clock = () => screen.queryByRole("button", { name: "What changed" });
    const press = async () =>
        fireEvent.click(await screen.findByRole("button", { name: "What changed" }));
    const button = (name: string) => screen.queryByRole("button", { name });
    const editor = (at = 0) =>
        EditorView.findFromDOM(document.querySelectorAll<HTMLElement>(".under .cm-content")[at])!;
    const under = () => document.querySelector("div.under")!;
    const words = (tag: "ins" | "del") =>
        [...document.querySelectorAll(tag)].map((one) => one.textContent).join("");
    const active = () => world.services.tabs.activeTab()!.id;
    const open = (path: string) => world.services.tabs.open(world.note(path));

    const start = async (mobile = false) => {
        world = new World(mobile);
        world.api.changeOnDisk(REPO, PATH, NOW_TEXT);
        world.api.changeOnDisk(REPO, "Beds/North bed.md", "Peas.\n");
        world.api.broughtText = OLD_TEXT;
        world.api.noteChanges.set(PATH, { at_ms: Date.now() });
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await open(PATH);
        await waitFor(() => expect(editor()).toBeTruthy());
    };

    beforeEach(async () => {
        await World.clear();
        width = 0;
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
    });
    afterEach(() => {
        NoteGraphRequests.shared.close(REPO, PATH);
        cleanup();
        vi.restoreAllMocks();
    });

    it("is not there for a note with no change, and nothing else speaks of one", async () => {
        await start();
        await press();
        await waitFor(() => expect(words("ins")).toBeTruthy());

        await open("Beds/North bed.md");
        await waitFor(() => expect(editor().state.doc.toString()).toBe("Peas.\n"));

        expect(clock()).toBeNull();
        expect(document.querySelector(".folium-toast")).toBeNull();
    });

    it("stands before the other buttons", async () => {
        await start();
        await waitFor(() => expect(clock()).toBeInTheDocument());

        const add = button("Add to this note")!;
        expect(clock()!.compareDocumentPosition(add)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(clock()).toHaveAttribute("title", "What changed");
    });

    // Its button lies over "Done" and would take the press.
    it("draws no cover chooser while the change shows", async () => {
        await start();
        expect(await screen.findByRole("button", { name: "Choose a cover" })).toBeInTheDocument();

        await press();
        await waitFor(() => expect(button("Done")).toBeInTheDocument());
        expect(button("Choose a cover")).toBeNull();

        await userEvent.click(button("Done")!);
        await waitFor(() => expect(button("Choose a cover")).toBeInTheDocument());
    });

    it("shows the marked words over the editor, which takes no typing", async () => {
        await start();
        const view = editor();

        await press();

        expect(await screen.findByText("Changed since you last read it")).toBeInTheDocument();
        expect(screen.getByText(/^By another program, today \d\d:\d\d$/)).toBeInTheDocument();
        expect(button("Bring back the old text")).toBeInTheDocument();
        expect(button("Done")).toBeInTheDocument();
        await waitFor(() => expect(words("del")).toBe("Water the mint weekly."));
        expect(words("ins")).toBe("Water the mint daily.");
        expect(clock()).toBeNull();
        expect(under()).toHaveAttribute("inert");
        expect(under()).toHaveAttribute("aria-hidden", "true");
        expect(editor()).toBe(view);
    });

    it.each([
        ["Done", () => fireEvent.click(button("Done")!)],
        ["Escape", () => fireEvent.keyDown(window, { key: "Escape" })],
    ])("gives the note back with %s, which was then read", async (_name, end) => {
        await start();
        await press();
        await screen.findByText("Changed since you last read it");

        await end();

        await waitFor(() => expect(world.api.notesRead).toEqual([PATH]));
        expect(screen.queryByText("Changed since you last read it")).toBeNull();
        expect(under()).not.toHaveAttribute("inert");
        expect(clock()).toBeNull();
        expect(document.activeElement).toBe(editor().contentDOM);
    });

    const graphShows = () => screen.queryByRole("complementary", { name: "Graph of this note" });

    it.each([
        ["lies over the note", 600, false],
        ["is beside the note", 1400, true],
    ])("shows the change when the graph %s", async (_name, wide, stays) => {
        width = wide;
        await start();
        await waitFor(() => expect(clock()).toBeInTheDocument());
        NoteGraphRequests.shared.toggle(REPO, PATH);
        await waitFor(() => expect(graphShows()).toBeInTheDocument());

        await press();

        await screen.findByText("Changed since you last read it");
        await settled();
        expect(!!graphShows()).toBe(stays);
    });

    it("takes no dropped file while the change shows", async () => {
        await start();
        await press();
        await screen.findByText("Changed since you last read it");
        TreeDrag.shared.start(REPO, { path: "Beds/North bed.md", kind: "Note" } as never);
        const drop = new Event("drop", { bubbles: true, cancelable: true });
        const data = { types: ["application/x-folium-path"], files: [], getData: () => "" };
        Object.defineProperty(drop, "dataTransfer", { value: data });
        // Below the text, so that no place of the pointer has to be worked out.
        Object.defineProperty(drop, "clientY", { value: 150 });

        document.querySelector(".page .change")!.dispatchEvent(drop);
        await settled();
        TreeDrag.shared.end();

        expect(editor().state.doc.toString()).toBe(NOW_TEXT);
    });

    it("comes while the note is open", async () => {
        await start();
        await open("Beds/North bed.md");
        await waitFor(() => expect(clock()).toBeNull());

        world.api.noteChanges.set("Beds/North bed.md", { at_ms: 1 });
        world.api.events.emitNoteMarked({ repo_id: REPO, paths: ["Beds/North bed.md"] });

        await waitFor(() => expect(clock()).toBeInTheDocument());
    });

    it("ends when the person goes to another tab, also when nothing was typed", async () => {
        await start();
        await waitFor(() => expect(clock()).toBeInTheDocument());

        await world.services.tabs.open(world.note("Beds/North bed.md"), { newTab: true });

        await waitFor(() => expect(world.api.notesRead).toEqual([PATH]));
    });

    it("stays while another screen of the window shows the note", async () => {
        await start();
        await waitFor(() => expect(clock()).toBeInTheDocument());

        await world.services.tabs.open(world.note(PATH), { copy: true, newTab: true });
        await settled();
        expect(world.api.notesRead).toEqual([]);

        await open("Beds/North bed.md");
        await waitFor(() => expect(world.api.notesRead).toContain(PATH));
    });

    it("stays when the window only hides", async () => {
        await start();
        await waitFor(() => expect(clock()).toBeInTheDocument());

        Object.defineProperty(document, "visibilityState", {
            value: "hidden",
            configurable: true,
        });
        document.dispatchEvent(new Event("visibilitychange"));
        Reflect.deleteProperty(document, "visibilityState");
        await settled();

        expect(world.api.notesRead).toEqual([]);
    });

    it("goes with a note that gets another name", async () => {
        await start();
        await waitFor(() => expect(clock()).toBeInTheDocument());
        const read = vi.spyOn(world.api, "noteOpened");
        world.api.noteChanges.set("Beds/Rain plan.md", { at_ms: 1 });

        await new FileActions(world.services).renameTo(REPO, PATH, "Rain plan");

        await waitFor(() => expect(read).toHaveBeenCalledWith(REPO, "Beds/Rain plan.md"));
        await waitFor(() => expect(clock()).toBeInTheDocument());
        expect(world.api.notesRead).toEqual([]);
    });

    it("puts the old text into the note, and Undo gives the new one back", async () => {
        await start();
        await press();
        await screen.findByText("Changed since you last read it");

        await fireEvent.click(button("Bring back the old text")!);

        await waitFor(() => expect(editor().state.doc.toString()).toBe(OLD_TEXT));
        expect(screen.queryByText("Changed since you last read it")).toBeNull();
        expect(clock()).toBeNull();

        await fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
        await waitFor(() => expect(editor().state.doc.toString()).toBe(NOW_TEXT));
        expect(clock()).toBeNull();
    });

    it("shows the bar of a phone, and Back closes the change first", async () => {
        width = 400;
        await start(true);
        await waitFor(() => expect(clock()).toBeInTheDocument());
        const foot = () => document.querySelector('[data-bar="foot"]');
        expect(foot()).toBeInTheDocument();
        const details = button("Note details")!;
        expect(clock()!.compareDocumentPosition(details)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

        await press();

        expect(await screen.findByText("What changed")).toBeInTheDocument();
        expect(screen.getByText(/^By another program, today/)).toBeInTheDocument();
        expect(screen.queryByText("Changed since you last read it")).toBeNull();
        expect(button("Bring back the old text")).toBeInTheDocument();
        expect(button("Done")).toBeNull();
        expect(button("Note details")).toBeNull();
        expect(button("More")).toBeNull();
        expect(clock()).toBeNull();
        expect(foot()).toBeNull();

        await fireEvent.click(button("Back")!);

        await waitFor(() => expect(world.api.notesRead).toEqual([PATH]));
        expect(screen.queryByText("What changed")).toBeNull();
        expect(button("Note details")).toBeInTheDocument();
        expect(foot()).toBeInTheDocument();
        // The focus of the text would bring up the keyboard.
        expect(document.activeElement).toBe(under());
    });
});
