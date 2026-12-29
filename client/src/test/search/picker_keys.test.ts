import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { EditorView } from "@codemirror/view";
import type { Component } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneShell } from "../../components/phone/PhoneShell";
import OverlayHost from "../../components/overlay/OverlayHost.svelte";
import Picker from "../../components/search/Picker.svelte";
import { FilePicker } from "../../js/app/files/FilePicker";
import type { PickerChoice } from "../../js/app/search/PickerChoice";
import type { SearchRequest, SearchResponse } from "../../js/bindings";
// The page of a test cannot take a new selection while the editor writes one.
import "../editor/open";
import ScreenHarness from "../editor/ScreenHarness.svelte";
import { NOTE, TABLE } from "../editor/table_page";
import { FakeApi } from "../fake_api";
import BarHarness from "../phone/BarHarness.svelte";
import PageHarness from "../phone/PageHarness.svelte";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;
const FROM = "Plants/Beds/Water plan.md";

let world: World;

async function ready(note: string): Promise<void> {
    await World.clear();
    world = new World();
    const add = (path: string, text: string) => world.api.changeOnDisk(REPO, path, text);
    add(FROM, note);
    add("Plants/Beds/Thyme.md", "A low herb.");
    add("Plants/Beds/Herb corner.md", "Cut the thyme back.");
    add("Plants/Beds/Bed map.html", "<p>map</p>");
    await world.services.repos.start();
    await world.services.tree.load(REPO);
}

const field = () => document.querySelector<HTMLInputElement>('[aria-label="Search"] input')!;
const type = (value: string) => fireEvent.input(field(), { target: { value } });
const press = (key: string, more: KeyboardEventInit = {}) =>
    fireEvent.keyDown(field(), { key, ...more });
const text = (element: Element) => element.textContent!.replace(/\s+/g, " ").trim();
const rows = () => screen.queryAllByRole("option");
const chosen = () => rows().filter((row) => row.getAttribute("aria-selected") === "true");
const newNote = () => screen.getByRole("button", { name: /New note/ });
const dialog = () => screen.queryByRole("dialog", { name: "Search" });

describe("the keys of the picker", () => {
    beforeEach(async () => ready("See "));

    function open(start = "all") {
        const picked: PickerChoice[] = [];
        const closed = vi.fn();
        render(PageHarness, {
            props: {
                services: world.services,
                phone: new PhoneShell(world.services),
                page: Picker as unknown as Component<Record<string, unknown>>,
                props: {
                    repoId: REPO,
                    fromPath: FROM,
                    start,
                    onpick: (choice: PickerChoice) => picked.push(choice),
                    onclose: closed,
                },
            },
        });
        return { picked, closed };
    }

    // Holds every answer back until the test gives it.
    function held() {
        const real = world.api.search.bind(world.api);
        const waiting: (() => Promise<void>)[] = [];
        world.api.search = (request: SearchRequest) =>
            new Promise<SearchResponse>((resolve) => {
                waiting.push(async () => resolve(await real(request)));
            });
        return async () => {
            await waiting.shift()!();
            await new Promise((done) => setTimeout(done));
        };
    }

    it("move through the hits and the new note, round, with the focus in the field", async () => {
        const { picked } = open();
        await type("thyme");
        await waitFor(() => expect(screen.getByText("2 found")).toBeInTheDocument());
        expect(chosen().map(text)).toEqual([expect.stringContaining("Thyme")]);
        await press("ArrowDown");
        await press("ArrowDown");
        expect(chosen()).toEqual([]);
        expect(newNote()).toHaveAttribute("aria-current", "true");
        await press("Enter");
        await press("ArrowDown");
        expect(chosen()[0]).toBe(rows()[0]);
        await press("ArrowUp");
        await press("ArrowUp");
        await press("Enter");
        expect(document.activeElement).toBe(field());
        expect(picked).toMatchObject([
            { kind: "new", name: "thyme" },
            { kind: "hit", hit: { title: "Herb corner" } },
        ]);
    });

    it("go with Tab to the first row of the next group, and with Shift Tab back", async () => {
        open();
        await type("beds");
        await waitFor(() => expect(screen.getByText("By folder")).toBeInTheDocument());
        await type("thyme");
        await waitFor(() => expect(screen.getByText("In the text")).toBeInTheDocument());
        const first = () => text(chosen()[0]);
        expect(first()).toContain("Thyme");
        await press("Tab");
        expect(first()).toContain("Herb corner");
        await press("Tab");
        expect(first()).not.toContain("Herb corner");
        await press("Tab", { shiftKey: true });
        expect(first()).toContain("Herb corner");
        expect(document.activeElement).toBe(field());
    });

    it("take with Enter the first hit of the words that are typed, not of older ones", async () => {
        const answer = held();
        const { picked } = open();
        await answer();
        await type("thyme");
        await press("Enter");
        expect(picked).toEqual([]);
        await answer();
        await waitFor(() => expect(picked).toMatchObject([{ hit: { title: "Thyme" } }]));
    });

    it("forget an Enter when more is typed", async () => {
        const answer = held();
        const { picked } = open();
        await answer();
        await type("thy");
        await press("Enter");
        await type("thyme");
        await answer();
        await answer();
        expect(picked).toEqual([]);
    });

    it("have the new note selected when nothing is found", async () => {
        const { picked } = open();
        await type("saffron");
        await waitFor(() => expect(screen.getByText("0 found")).toBeInTheDocument());
        expect(newNote()).toHaveAttribute("aria-current", "true");
        expect(text(newNote())).toContain("in Plants / Beds");
        await press("Enter");
        expect(picked).toEqual([{ kind: "new", name: "saffron" }]);
    });

    it("close it with Escape, and so does a press on the dimmed page", async () => {
        const { closed } = open();
        await press("Escape");
        const page = dialog()!;
        await fireEvent.pointerDown(page);
        await fireEvent.click(page);
        expect(closed).toHaveBeenCalledTimes(2);
        await fireEvent.pointerDown(field());
        await fireEvent.click(page);
        expect(closed).toHaveBeenCalledTimes(2);
    });

    it("say on the PC in each row what Enter does, also on one kind", async () => {
        open("notes");
        await waitFor(() => expect(rows().length).toBeGreaterThan(1));
        expect(
            rows()
                .map(text)
                .every((row) => row.includes("Adds a link")),
        ).toBe(true);
        expect(screen.getByText("Enter to add")).toBeInTheDocument();
    });
});

describe("the picker over a note on the PC", () => {
    const content = () => document.querySelector<HTMLElement>(".cm-content")!;
    const view = () => EditorView.findFromDOM(content())!;
    const written = () => view().state.doc.toString();

    async function open(note: string, from: number, to = from): Promise<void> {
        await ready(note);
        render(ScreenHarness, { props: { services: world.services, repoId: REPO, path: FROM } });
        await waitFor(() => expect(content()).not.toBeNull());
        view().dispatch({ selection: { anchor: from, head: to } });
    }

    const key = () =>
        fireEvent.keyDown(content(), { key: "L", keyCode: 76, ctrlKey: true, shiftKey: true });

    async function take(words: string, row: RegExp): Promise<void> {
        await type(words);
        await fireEvent.click(await screen.findByRole("option", { name: row }));
        await waitFor(() => expect(dialog()).toBeNull());
    }

    it("opens by its key with the chosen words in the field, all selected", async () => {
        await open("Sow the low herb here.", 8, 16);
        await key();
        await waitFor(() => expect(field().value).toBe("low herb"));
        expect([field().selectionStart, field().selectionEnd]).toEqual([0, 8]);
        expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
        await take("thyme", /^Thyme/);
        expect(written()).toBe("Sow the [[Thyme|low herb]] here.");
    });

    it("writes no other words when they are the title already", async () => {
        await open("Sow Thyme here.", 4, 9);
        await key();
        await take("thyme", /^Thyme/);
        expect(written()).toBe("Sow [[Thyme]] here.");
    });

    it("keeps the chosen words in the link to a new note", async () => {
        await open("Sow the low herb here.", 8, 16);
        await key();
        await type("Sage");
        await fireEvent.click(newNote());
        await waitFor(() => expect(written()).toBe("Sow the [[Sage|low herb]] here."));
    });

    it("puts the link after a selection of more than one line, with an empty field", async () => {
        await open("Sow it.\nWater it.", 0, 17);
        await key();
        expect(field().value).toBe("");
        await take("thyme", /^Thyme/);
        expect(written()).toBe("Sow it.\nWater it.[[Thyme]]");
    });

    it("never replaces chosen words with a page: it goes under the line", async () => {
        await open("See the plan here.\n", 8, 12);
        await key();
        await take("bed map", /Bed map/);
        expect(written()).toBe("See the plan here.\n![[Bed map.html]]\n");
    });

    const exists = async (path: string) =>
        (await world.api.openDocument(REPO, path).catch(() => null)) !== null;

    async function makeNote(name: string): Promise<void> {
        await key();
        await type(name);
        await fireEvent.click(newNote());
    }

    it("makes the new note in the folder of this one, then writes its link", async () => {
        await open("See ", 4);
        await makeNote("Sage");
        await waitFor(() => expect(written()).toBe("See [[Sage]]"));
        expect(await exists("Plants/Beds/Sage.md")).toBe(true);
    });

    it("names the file that was made when the name is taken", async () => {
        await open("See ", 4);
        await makeNote("Thyme");
        await waitFor(() => expect(written()).toMatch(/^See \[\[Thyme .*2.*\]\]$/));
        const name = written().slice(6, -2);
        expect(await exists(`Plants/Beds/${name}.md`)).toBe(true);
    });

    it("refuses a name with signs that a link cannot hold, and changes nothing", async () => {
        await open("See ", 4);
        const create = vi.spyOn(world.api, "createNote");
        const toast = vi.spyOn(world.services.overlays.toast, "show");
        await makeNote("C# beds");
        await waitFor(() => expect(toast).toHaveBeenCalledWith("A name cannot hold [ ] | # or ^."));
        expect(create).not.toHaveBeenCalled();
        expect(written()).toBe("See ");
    });

    it("says so and changes nothing when the note was not made", async () => {
        await open("Sow the low herb here.", 8, 16);
        vi.spyOn(world.api, "createNote").mockRejectedValue("no");
        const toast = vi.spyOn(world.services.overlays.toast, "show");
        await makeNote("Why mint?");
        await waitFor(() => expect(toast).toHaveBeenCalledOnce());
        expect(toast.mock.calls[0][0]).toContain("The note was not made.");
        expect(written()).toBe("Sow the low herb here.");
    });

    it("writes the link at its place when the text changed while the note was made", async () => {
        await open("See ", 4);
        const make = world.api.createNote.bind(world.api);
        let release = () => {};
        const held = new Promise<void>((done) => (release = done));
        vi.spyOn(world.api, "createNote").mockImplementation(async (...args) => {
            await held;
            return make(...args);
        });
        await makeNote("Sage");
        view().dispatch({ changes: { from: 0, insert: "Above.\n" } });
        expect(written()).toBe("Above.\nSee ");
        release();
        await waitFor(() => expect(written()).toBe("Above.\nSee [[Sage]]"));
    });

    it("writes after a link that the cursor is in", async () => {
        await open("See [[Thyme|me]] now", 9);
        await key();
        await take("herb corner", /Herb corner/);
        expect(written()).toBe("See [[Thyme|me]][[Herb corner]] now");
    });

    it("writes after a link of a text that the cursor is in", async () => {
        await open("See [the list](https://example.org) now", 7);
        await key();
        await take("thyme", /^Thyme/);
        expect(written()).toBe("See [the list](https://example.org)[[Thyme]] now");
    });

    it("writes over an open [[ before the cursor", async () => {
        await open("See ", 4);
        view().dispatch(view().state.replaceSelection("[[thy"), { userEvent: "input.type" });
        await screen.findByRole("option", { name: /Search everything/ });
        await key();
        await waitFor(() => expect(field().value).toBe("thy"));
        await take("thyme", /^Thyme/);
        expect(written()).toBe("See [[Thyme]]");
    });

    it("leaves the words after a [[ whose list was closed", async () => {
        await open("See ", 4);
        view().dispatch(view().state.replaceSelection("[[thy"), { userEvent: "input.type" });
        await screen.findByRole("option", { name: /Search everything/ });
        await fireEvent.keyDown(content(), { key: "Escape", keyCode: 27 });
        await key();
        expect(field().value).toBe("");
        await take("thyme", /^Thyme/);
        expect(written()).toBe("See [[thy[[Thyme]]");
    });

    it("brings the top of a page that was put in into view", async () => {
        await open("See the plan here.\n", 8);
        const scroll = vi.spyOn(EditorView, "scrollIntoView");
        await key();
        await take("bed map", /Bed map/);
        expect(scroll).toHaveBeenCalledWith(written().indexOf("![["), { y: "start" });
        expect(view().state.selection.main.head).toBe(written().length);
        scroll.mockRestore();
    });

    it("gives the focus back to the field after a press on the list", async () => {
        await open("See ", 4);
        await key();
        dialog()!.focus();
        expect(document.activeElement).toBe(field());
        screen.getByRole("listbox").setAttribute("tabindex", "-1");
        screen.getByRole("listbox").focus();
        expect(document.activeElement).toBe(field());
    });

    it("gives the cursor its old place on Escape", async () => {
        await open("Sow the low herb here.", 8, 16);
        const focused = vi.spyOn(EditorView.prototype, "focus");
        await key();
        await press("Escape");
        expect(dialog()).toBeNull();
        expect(focused).toHaveBeenCalled();
        const { from, to } = view().state.selection.main;
        expect([from, to, written()]).toEqual([8, 16, "Sow the low herb here."]);
        focused.mockRestore();
    });

    it("does not open by its key in a note that is read only", async () => {
        await ready("See ");
        const opened = world.api.openDocument.bind(world.api);
        world.api.openDocument = async (repo, path) => ({
            ...(await opened(repo, path)),
            read_only: "This note cannot be changed.",
        });
        render(ScreenHarness, { props: { services: world.services, repoId: REPO, path: FROM } });
        await waitFor(() => expect(content()).not.toBeNull());
        await key();
        expect(dialog()).toBeNull();
    });

    it("opens from Search everything with the typed words, which the choice replaces", async () => {
        await open("See ", 4);
        view().dispatch(view().state.replaceSelection("[[thyme"), { userEvent: "input.type" });
        await fireEvent.click(await screen.findByRole("option", { name: /Search everything/ }));
        expect(field().value).toBe("thyme");
        expect(field().selectionStart).toBe(field().selectionEnd);
        await fireEvent.click(await screen.findByRole("option", { name: /^Thyme/ }));
        await waitFor(() => expect(written()).toBe("See [[Thyme]]"));
    });

    it("opens by Tab in the [[ list with the typed words, which the choice replaces", async () => {
        await open("See ", 4);
        view().dispatch(view().state.replaceSelection("[[thyme"), { userEvent: "input.type" });
        await screen.findByRole("option", { name: /Search everything/ });
        await fireEvent.keyDown(content(), { key: "Tab", keyCode: 9 });
        expect(field().value).toBe("thyme");
        await fireEvent.click(await screen.findByRole("option", { name: /^Thyme/ }));
        await waitFor(() => expect(written()).toBe("See [[Thyme]]"));
    });
});

describe("Link to another note in the details of a phone", () => {
    const content = () => document.querySelector<HTMLElement>(".cm-content")!;
    const view = () => EditorView.findFromDOM(content())!;

    async function sheet(note: string, place?: number): Promise<void> {
        await ready(note);
        const phone = new PhoneShell(world.services);
        phone.narrow = true;
        render(BarHarness, {
            props: { services: world.services, phone, repoId: REPO, path: FROM },
        });
        await waitFor(() => expect(content()).not.toBeNull());
        if (place !== undefined) {
            view().dispatch({ selection: { anchor: place }, userEvent: "select.pointer" });
        }
        phone.showRelations(REPO, FROM);
        await fireEvent.click(await screen.findByRole("tab", { name: "Relations" }));
        await fireEvent.click(await screen.findByRole("button", { name: "Link to another note" }));
        await screen.findByRole("dialog", { name: "Search" });
    }

    async function take(): Promise<void> {
        await type("thyme");
        await fireEvent.click(await screen.findByRole("option", { name: /^Thyme/ }));
        await waitFor(() => expect(dialog()).toBeNull());
    }

    it("opens the picker on the notes, and types nothing", async () => {
        await sheet("See ");
        expect(screen.getByRole("button", { name: "Notes" })).toHaveAttribute(
            "aria-pressed",
            "true",
        );
        expect(content().textContent).toBe("See ");
    });

    it("puts the link at the end when the cursor was never in the note", async () => {
        await sheet("---\ntags: a\n---\nSee.");
        await take();
        expect(view().state.doc.toString()).toBe("---\ntags: a\n---\nSee.\n[[Thyme]]");
    });

    it("puts the link at the cursor that the person placed", async () => {
        await sheet("See  now", 4);
        await take();
        expect(view().state.doc.toString()).toBe("See [[Thyme]] now");
    });
});

describe("the button that adds to a note on the PC", () => {
    const content = () => document.querySelector<HTMLElement>(".cm-content")!;
    const view = () => EditorView.findFromDOM(content())!;
    const written = () => view().state.doc.toString();
    const button = () => screen.queryByRole("button", { name: "Add to this note" });
    const entry = (name: string) => screen.getByRole("menuitem", { name });
    const ENTRIES = ["Artifact...", "Link...", "File from this PC..."];

    afterEach(() => vi.restoreAllMocks());

    async function shown(): Promise<void> {
        render(OverlayHost, { props: { overlays: world.services.overlays } });
        render(ScreenHarness, { props: { services: world.services, repoId: REPO, path: FROM } });
        await waitFor(() => expect(content()).not.toBeNull());
    }

    async function open(note: string, place?: number): Promise<void> {
        await ready(note);
        await shown();
        if (place !== undefined) {
            view().dispatch({ selection: { anchor: place }, userEvent: "select.pointer" });
        }
    }

    async function press(name?: string): Promise<void> {
        await fireEvent.click(button()!);
        if (name) await fireEvent.click(entry(name));
    }

    async function take(words: string, row: RegExp): Promise<void> {
        await type(words);
        await fireEvent.click(await screen.findByRole("option", { name: row }));
        await waitFor(() => expect(dialog()).toBeNull());
    }

    const chip = (name: string) => screen.getByRole("button", { name });

    it("has a menu with the three ways and their keys", async () => {
        await open("See ");
        await press();
        expect(
            screen.getAllByRole("menuitem").map((row) => row.getAttribute("aria-label")),
        ).toEqual(ENTRIES);
        expect(entry("Artifact...")).toHaveAttribute("aria-keyshortcuts", "Control+Shift+A");
        expect(entry("Link...")).toHaveAttribute("aria-keyshortcuts", "Control+Shift+L");
    });

    it("opens the picker on the artifacts, and the choice goes in at the cursor", async () => {
        await open("Sow it.\nWater it.", 7);
        await press("Artifact...");
        expect(chip("Artifacts")).toHaveAttribute("aria-pressed", "true");
        await take("bed map", /Bed map/);
        expect(written()).toBe("Sow it.\n![[Bed map.html]]\n\nWater it.");
    });

    it("opens the picker on all for a link, at the cursor", async () => {
        await open("See  now", 4);
        await press("Link...");
        expect(chip("All")).toHaveAttribute("aria-pressed", "true");
        await take("thyme", /^Thyme/);
        expect(written()).toBe("See [[Thyme]] now");
    });

    it("writes at the end when the cursor was never in the note", async () => {
        await open("---\ntags: a\n---\nSee.");
        await press("Link...");
        await take("thyme", /^Thyme/);
        expect(written()).toBe("---\ntags: a\n---\nSee.\n[[Thyme]]");
    });

    it("puts a file at the cursor", async () => {
        vi.spyOn(FilePicker, "pick").mockResolvedValue([new File(["x"], "plan.pdf")]);
        await open("Rake the beds", 5);
        await press("File from this PC...");
        await waitFor(() =>
            expect(written()).toBe(
                "Rake [plan.pdf](.attachments/Water%20plan.md/plan.pdf)the beds",
            ),
        );
    });

    it("puts a file at the end when the cursor was never in the note", async () => {
        vi.spyOn(FilePicker, "pick").mockResolvedValue([new File(["x"], "plan.pdf")]);
        await open("---\ntags: a\n---\nSee.");
        await press("File from this PC...");
        await waitFor(() =>
            expect(written()).toBe(
                "---\ntags: a\n---\nSee.\n[plan.pdf](.attachments/Water%20plan.md/plan.pdf)",
            ),
        );
    });

    it("gives the focus back to the note when the menu or the picker closes", async () => {
        await open("See ", 4);
        const focused = vi.spyOn(EditorView.prototype, "focus");
        await press();
        await fireEvent.keyDown(document.activeElement!, { key: "Escape" });
        expect(screen.queryByRole("menu")).toBeNull();
        expect(focused).toHaveBeenCalledTimes(1);
        await press("Link...");
        focused.mockClear();
        await fireEvent.keyDown(field(), { key: "Escape" });
        expect(dialog()).toBeNull();
        expect(focused).toHaveBeenCalled();
    });

    it("has its entries off in a note that cannot be written", async () => {
        await ready("See ");
        const opened = world.api.openDocument.bind(world.api);
        world.api.openDocument = async (repo, path) => ({
            ...(await opened(repo, path)),
            read_only: "This note cannot be changed.",
        });
        await shown();
        await press();
        for (const name of ENTRIES) expect(entry(name)).toHaveAttribute("aria-disabled", "true");
    });

    it("has its entries off with a cell open, which stays open", async () => {
        await open(NOTE);
        const cell = await waitFor(() => {
            const found = content().querySelector('[data-row="1"][data-column="0"]');
            expect(found).not.toBeNull();
            return found!;
        });
        await fireEvent.mouseDown(cell, { button: 0 });
        const input = () => content().querySelector("textarea");
        await waitFor(() => expect(input()).not.toBeNull());
        // A press moves the focus to the button before the click.
        await fireEvent.pointerDown(button()!);
        button()!.focus();
        await press();
        for (const name of ENTRIES) expect(entry(name)).toHaveAttribute("aria-disabled", "true");
        await fireEvent.keyDown(document.activeElement!, { key: "Escape" });
        expect(document.activeElement).toBe(input());
        expect(written()).toContain(TABLE);
    });

    it("is not there when the tab has no note to show", async () => {
        await ready("See ");
        world.api.openDocument = async () => Promise.reject("gone");
        render(ScreenHarness, { props: { services: world.services, repoId: REPO, path: FROM } });
        await screen.findByText("This note did not open.");
        expect(button()).toBeNull();
    });

    it("is not there on a phone", async () => {
        await ready("See ");
        const phone = new PhoneShell(world.services);
        phone.narrow = true;
        render(PageHarness, {
            props: {
                services: world.services,
                phone,
                page: ScreenHarness as unknown as Component<Record<string, unknown>>,
                props: { services: world.services, repoId: REPO, path: FROM },
            },
        });
        await waitFor(() => expect(content()).not.toBeNull());
        expect(screen.getByRole("button", { name: "Note details" })).toBeInTheDocument();
        expect(button()).toBeNull();
    });

    it("has a key for the artifacts", async () => {
        await open("See ", 4);
        await fireEvent.keyDown(content(), {
            key: "A",
            keyCode: 65,
            ctrlKey: true,
            shiftKey: true,
        });
        expect(chip("Artifacts")).toHaveAttribute("aria-pressed", "true");
        await take("bed map", /Bed map/);
        expect(written()).toContain("![[Bed map.html]]");
    });
});
