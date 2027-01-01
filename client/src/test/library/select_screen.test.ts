import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import { Menu } from "../../js/app/overlay/Menu";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import { mockInvoke } from "../tauri";
import LibraryHarness from "./LibraryHarness.svelte";
import SelectionBar from "../../components/library/SelectionBar.svelte";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "windows" }));

// The back gesture of Android, as the window would hand it to the page.
const android = vi.hoisted(() => ({ back: null as null | (() => void) }));
vi.mock("@tauri-apps/api/app", async (original) => ({
    ...(await original<object>()),
    onBackButtonPress: async (back: () => void) => {
        android.back = back;
        return { unregister: async () => {} };
    },
}));

const REPO = "sample";
const PAGES = ["Garden/Beds/Bean rows.html", "Garden/Clay pots.html", "Garden/Moon table.html"];

async function world(mobile = false) {
    await World.clear();
    const made = new World(mobile);
    for (const { path } of await made.api.listArtifacts(REPO)) {
        await made.api.deleteEntry(REPO, path);
    }
    PAGES.forEach((path) => made.api.changeOnDisk(REPO, path, "page"));
    mockInvoke({
        artifact_access: () => ({ url: "about:blank", external: false, restart: false }),
        artifact_storage_all: () => ({}),
    });
    return made;
}

const card = (name: string) => screen.findByRole("button", { name: new RegExp(`^${name},`) });
const opened = (made: World) => TabState.target(made.services.tabs.activeTab());
const picked = () =>
    screen
        .queryAllByRole("button", { pressed: true })
        .filter((one) => one.classList.contains("artifact-card"))
        .map((one) => one.getAttribute("aria-label")!.split(",")[0])
        .sort();
const bar = () => screen.queryByRole("toolbar", { name: "Selected artifacts" });
const menu = (made: World) => get(made.services.overlays.store.menu)!;
const labels = (made: World) =>
    menu(made).entries.flatMap((one) => (Menu.isItem(one) ? [one.label] : []));

function choose(made: World, label: string): void {
    const found = menu(made).entries.find((one) => Menu.isItem(one) && one.label === label);
    if (!found || !Menu.isItem(found)) throw new Error(`no menu entry ${label}`);
    made.services.overlays.store.dismiss();
    found.pick!(found);
}

// The library in the whole window, which has the window "Move to...".
async function shell(width = 1200, mobile = false) {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
    const made = await world(mobile);
    render(AppShell, { props: { services: made.services } });
    await waitFor(() => expect(get(made.services.repos.ready)).toBe(true));
    await made.services.tabs.open({ kind: "library", repoId: FakeApi.REPO_ID });
    await card("Clay pots");
    return made;
}

const toTop = async () =>
    fireEvent.click(await screen.findByRole("option", { name: /Top of the notebook/ }));

async function library() {
    const made = await world();
    render(LibraryHarness, { services: made.services });
    await card("Clay pots");
    return made;
}

const key = (name: string, extra = {}, at: Element = document.body) =>
    fireEvent.keyDown(at, { key: name, ...extra });

describe("picking in the library", () => {
    it("opens with a click while nothing is picked", async () => {
        const made = await library();

        await fireEvent.click(await card("Clay pots"));

        await waitFor(() => expect(opened(made)?.path).toBe(PAGES[1]));
        expect(bar()).toBeNull();
    });

    it("picks with Ctrl+click, then with each click", async () => {
        const made = await library();

        await fireEvent.click(await card("Clay pots"), { ctrlKey: true, detail: 1 });
        await fireEvent.click(await card("Moon table"), { detail: 1 });

        expect(picked()).toEqual(["Clay pots", "Moon table"]);
        expect(within(bar()!).getByText("2 selected")).toBeVisible();
        expect(opened(made)?.path).toBeFalsy();
        await fireEvent.click(await card("Moon table"), { detail: 1 });
        expect(picked()).toEqual(["Clay pots"]);
    });

    it("picks a row with Shift+click", async () => {
        await library();
        const cards = document.querySelectorAll<HTMLElement>(".artifact-card");

        await fireEvent.click(cards[0], { ctrlKey: true, detail: 1 });
        await fireEvent.click(cards[2], { shiftKey: true, detail: 1 });

        expect(picked()).toHaveLength(3);
    });

    it("picks with the check mark of a card", async () => {
        await library();

        await fireEvent.click((await card("Clay pots")).querySelector(".mark")!, { detail: 1 });

        expect(picked()).toEqual(["Clay pots"]);
    });

    it("has the bar with its buttons, and Close ends it", async () => {
        await library();
        await key("a", { ctrlKey: true });

        const tools = within(bar()!);
        expect(tools.getByText("3 selected")).toBeVisible();
        for (const name of ["Select all", "Move", "Delete", "Close"]) {
            expect(tools.getByRole("button", { name })).toBeVisible();
        }
        await fireEvent.click(tools.getByRole("button", { name: "Close" }));
        expect(bar()).toBeNull();
        expect(picked()).toEqual([]);
    });

    it("ends with Escape", async () => {
        await library();
        await key("a", { ctrlKey: true });

        await key("Escape");

        expect(bar()).toBeNull();
    });

    it("leaves Ctrl+A and Escape of the filter field to the field", async () => {
        await library();
        const field = screen.getByPlaceholderText("Filter by name or folder");

        await key("a", { ctrlKey: true }, field);
        expect(bar()).toBeNull();
        await key("a", { ctrlKey: true });
        await key("Escape", {}, field);
        expect(bar()).not.toBeNull();
    });

    it("drops a card that the filter takes away", async () => {
        await library();
        await key("a", { ctrlKey: true });

        await fireEvent.input(screen.getByPlaceholderText("Filter by name or folder"), {
            target: { value: "clay" },
        });

        await waitFor(() => expect(within(bar()!).getByText("1 selected")).toBeVisible());
    });

    it("asks to delete the picked ones with the Delete key, also from a card", async () => {
        const made = await library();
        await fireEvent.click(await card("Clay pots"), { ctrlKey: true, detail: 1 });
        await fireEvent.click(await card("Moon table"), { detail: 1 });

        await key("Delete", {}, await card("Bean rows"));

        await waitFor(() =>
            expect(get(made.services.overlays.store.question)?.title).toBe("Delete 2 artifacts?"),
        );
    });

    it("opens the folder window for Move and moves the picked ones", async () => {
        const made = await shell();
        await key("a", { ctrlKey: true });

        await fireEvent.click(within(bar()!).getByRole("button", { name: "Move" }));
        expect(await screen.findByText("Move 3 artifacts")).toBeInTheDocument();
        expect(await screen.findByRole("option", { name: /Beds/ })).toBeInTheDocument();
        await toTop();

        await waitFor(async () =>
            expect((await made.api.listArtifacts(REPO)).map((one) => one.path).sort()).toEqual([
                "Bean rows.html",
                "Clay pots.html",
                "Moon table.html",
            ]),
        );
    });

    it("starts with Select in the menu of a card", async () => {
        const made = await library();

        await fireEvent.contextMenu(await card("Clay pots"));
        // The menu waits for the notes that link to the page.
        await waitFor(() => expect(labels(made)).toContain("Select"));
        const all = labels(made);
        expect(all.indexOf("Copy link for other apps")).toBe(all.indexOf("Copy link") + 1);
        expect(all.indexOf("Select")).toBe(all.indexOf("Copy link for other apps") + 1);
        expect(all.indexOf("Open its folder")).toBe(all.indexOf("Move to...") + 1);
        choose(made, "Select");

        await waitFor(() => expect(picked()).toEqual(["Clay pots"]));
    });

    it("counts a set and its files", async () => {
        const made = await world();
        await made.services.looks.start();
        await made.services.looks.load(REPO);
        ["a", "b"].forEach((name) =>
            made.api.changeOnDisk(REPO, `Garden/Seeds/${name}.html`, "page"),
        );
        await made.services.looks.markSet(REPO, "Garden/Seeds", true);
        render(LibraryHarness, { services: made.services });
        await screen.findByRole("button", { name: "Seeds, set of 2 files" });

        await key("a", { ctrlKey: true });

        expect(within(bar()!).getByText("4 selected")).toBeVisible();
        expect(within(bar()!).getByText("1 set, 2 files")).toBeVisible();
    });
});

describe("while several are moved or deleted", () => {
    const question = (made: World) => get(made.services.overlays.store.question);
    const asked = (made: World) =>
        waitFor(() => {
            expect(question(made)).toBeTruthy();
            return question(made)!;
        });

    // The action ends a moment after its question was answered.
    const answered = () => new Promise((resolve) => setTimeout(resolve, 0));

    // Holds back the read of the links, which comes before the question.
    function hold(made: World) {
        let go = () => {};
        const held = new Promise<void>((resolve) => (go = resolve));
        const links = made.api.noteLinks.bind(made.api);
        const read = vi.spyOn(made.api, "noteLinks").mockImplementation(async (repo, path) => {
            await held;
            return links(repo, path);
        });
        return { go, read };
    }

    it("keeps the selection and starts nothing before the question", async () => {
        const made = await library();
        await fireEvent.click(await card("Clay pots"), { ctrlKey: true, detail: 1 });
        const wait = hold(made);
        const field = screen.getByPlaceholderText("Filter by name or folder");

        await key("Delete");
        await waitFor(() => expect(wait.read).toHaveBeenCalled());
        await key("Escape");
        await key("a", { ctrlKey: true });
        await key("Delete");
        await fireEvent.click(await card("Moon table"), { detail: 1 });
        await fireEvent.input(field, { target: { value: "bean" } });
        await fireEvent.click(within(bar()!).getByRole("button", { name: "Close" }));
        await fireEvent.contextMenu(await card("Moon table"));

        expect(picked()).toEqual(["Clay pots"]);
        expect(get(made.services.overlays.store.menu)).toBeFalsy();
        expect(opened(made)?.path).toBeFalsy();
        wait.go();
        const open = await asked(made);
        expect(open.title).toBe("Delete 1 artifact?");
        open.answer(false, "");
        await answered();
        await key("Escape");
        await waitFor(() => expect(bar()).toBeNull());
    });

    it("asks nothing when the library is no longer shown", async () => {
        const made = await world();
        const view = render(LibraryHarness, { services: made.services });
        await card("Clay pots");
        await key("a", { ctrlKey: true });
        const wait = hold(made);
        const remove = vi.spyOn(made.api, "deleteEntry");
        await key("Delete");
        await waitFor(() => expect(wait.read).toHaveBeenCalled());

        view.unmount();
        wait.go();
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(question(made)).toBeFalsy();
        expect(remove).not.toHaveBeenCalled();
    });

    it("deletes nothing when a picked set got another file", async () => {
        const made = await world();
        await made.services.looks.start();
        await made.services.looks.load(REPO);
        ["a", "b"].forEach((name) =>
            made.api.changeOnDisk(REPO, `Garden/Seeds/${name}.html`, "page"),
        );
        await made.services.looks.markSet(REPO, "Garden/Seeds", true);
        render(LibraryHarness, { services: made.services });
        const seeds = await screen.findByRole("button", { name: "Seeds, set of 2 files" });
        await fireEvent.click(seeds, { ctrlKey: true, detail: 1 });
        const remove = vi.spyOn(made.api, "deleteEntry");
        const toast = vi.spyOn(made.services.overlays.toast, "show");

        await key("Delete");
        const open = await asked(made);
        made.api.changeOnDisk(REPO, "Garden/Seeds/c.html", "page");
        open.answer(true, "");

        await waitFor(() =>
            expect(toast).toHaveBeenCalledWith("The files changed, so nothing was deleted."),
        );
        expect(remove).not.toHaveBeenCalled();
    });

    it("moves nothing when a picked card went away", async () => {
        const made = await shell();
        made.api.changeOnDisk(REPO, "Plan.md", `[[${PAGES[1]}]]`);
        await key("a", { ctrlKey: true });
        // Only a note that cannot be changed makes a move ask.
        const preview = made.api.renamePreview.bind(made.api);
        vi.spyOn(made.api, "renamePreview").mockImplementation(async (repo, from, to) => ({
            ...(await preview(repo, from, to)),
            unread: [{ path: "Locked.md" }] as never,
        }));
        const rename = vi.spyOn(made.api, "renameEntry");
        const toast = vi.spyOn(made.services.overlays.toast, "show");
        await fireEvent.click(within(bar()!).getByRole("button", { name: "Move" }));
        await toTop();
        const open = await asked(made);

        await made.api.deleteEntry(REPO, PAGES[2]);
        await waitFor(() => expect(picked()).toHaveLength(2));
        open.answer(true, "");

        await waitFor(() =>
            expect(toast).toHaveBeenCalledWith("The files changed, so nothing was moved."),
        );
        expect(rename).not.toHaveBeenCalled();
    });

    it("has a menu of a picked card that acts on all picked", async () => {
        const made = await library();
        await fireEvent.click(await card("Clay pots"), { ctrlKey: true, detail: 1 });
        await fireEvent.click(await card("Moon table"), { detail: 1 });

        await fireEvent.contextMenu(await card("Clay pots"));
        await waitFor(() => expect(labels(made)).toContain("Deselect"));
        expect(labels(made)).not.toContain("Select");
        choose(made, "Delete");
        const open = await asked(made);
        expect(open.title).toBe("Delete 2 artifacts?");
        open.answer(false, "");
        await answered();

        await fireEvent.contextMenu(await card("Clay pots"));
        await waitFor(() => expect(labels(made)).toContain("Deselect"));
        choose(made, "Deselect");
        await waitFor(() => expect(picked()).toEqual(["Moon table"]));
    });

    it("has a menu of another card that acts on that card", async () => {
        const made = await library();
        await fireEvent.click(await card("Clay pots"), { ctrlKey: true, detail: 1 });
        await fireEvent.click(await card("Moon table"), { detail: 1 });

        await fireEvent.contextMenu(await card("Bean rows"));
        await waitFor(() => expect(labels(made)).toContain("Select"));
        choose(made, "Delete");

        expect((await asked(made)).title).toBe("Delete Bean rows?");
    });

    it("opens the folder of a set from its card", async () => {
        const made = await world();
        await made.services.looks.start();
        await made.services.looks.load(REPO);
        ["a", "b"].forEach((name) =>
            made.api.changeOnDisk(REPO, `Garden/Seeds/${name}.html`, "page"),
        );
        await made.services.looks.markSet(REPO, "Garden/Seeds", true);
        render(LibraryHarness, { services: made.services });

        await fireEvent.contextMenu(
            await screen.findByRole("button", { name: "Seeds, set of 2 files" }),
        );
        await waitFor(() => expect(labels(made)).toContain("Open its folder"));
        choose(made, "Open its folder");

        await waitFor(() => expect(get(made.services.tree.marked)?.path).toBe("Garden/Seeds"));
    });
});

describe("Open its folder", () => {
    afterEach(() => vi.restoreAllMocks());

    async function show(width: number, mobile: boolean) {
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
        const made = await world(mobile);
        render(AppShell, { props: { services: made.services } });
        await waitFor(() => expect(get(made.services.repos.ready)).toBe(true));
        await made.services.tabs.open({ kind: "library", repoId: FakeApi.REPO_ID });
        await fireEvent.contextMenu(await card("Bean rows"));
        return made;
    }

    it("marks the file in Files, with its folder open", async () => {
        const made = await show(1200, false);

        choose(made, "Open its folder");

        const row = await screen.findByRole("treeitem", { name: "Bean rows" });
        await waitFor(() => expect(row).toHaveAttribute("aria-selected", "true"));
        expect(screen.getByRole("treeitem", { name: "Beds" })).toHaveAttribute(
            "aria-expanded",
            "true",
        );
    });

    it("shows the list of that folder on a phone, with the file marked", async () => {
        const made = await show(390, true);

        choose(made, "Open its folder");

        const list = within(await screen.findByRole("region", { name: "Files" }));
        const row = await list.findByRole("treeitem", { name: "Bean rows" });
        await waitFor(() => expect(row).toHaveAttribute("aria-selected", "true"));
        expect(list.getByRole("treeitem", { name: "Beds" })).toHaveAttribute(
            "aria-expanded",
            "true",
        );
        expect(list.getByRole("button", { name: "Back" })).toBeInTheDocument();
    });

    it("has the bar in place of the bottom bar on a phone", async () => {
        const made = await show(390, true);
        const dock = () => screen.queryByRole("button", { name: "Graph" });
        expect(dock()).not.toBeNull();

        choose(made, "Select");

        await waitFor(() => expect(bar()).not.toBeNull());
        await waitFor(() => expect(dock()).toBeNull());
        await fireEvent.click(within(bar()!).getByRole("button", { name: "Close" }));
        await waitFor(() => expect(dock()).not.toBeNull());
    });

    it("ends the picking with the back gesture of Android", async () => {
        const made = await show(390, true);
        choose(made, "Select");
        await waitFor(() => expect(bar()).not.toBeNull());
        await waitFor(() => expect(android.back).not.toBeNull());

        android.back!();

        await waitFor(() => expect(bar()).toBeNull());
        expect(opened(made)?.kind).toBe("library");
    });

    it("has no line for the folder in the menu of Files itself", async () => {
        const made = await show(1200, false);
        made.services.overlays.store.dismiss();
        made.services.tree.toggle(REPO, "Garden", true);

        await fireEvent.contextMenu(await screen.findByRole("treeitem", { name: "Clay pots" }));

        await waitFor(() => expect(labels(made)).toContain("Move to..."));
        expect(labels(made)).not.toContain("Open its folder");
    });
});

describe("the Select button", () => {
    afterEach(() => vi.restoreAllMocks());

    async function show(width: number, mobile: boolean) {
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
        const made = await world(mobile);
        render(AppShell, { props: { services: made.services } });
        await waitFor(() => expect(get(made.services.repos.ready)).toBe(true));
        await made.services.tabs.open({ kind: "library", repoId: FakeApi.REPO_ID });
        await card("Clay pots");
        return made;
    }

    const button = () => screen.queryByRole("button", { name: "Select" });
    const tool = (name: string) => within(bar()!).getByRole("button", { name });
    const question = (made: World) => get(made.services.overlays.store.question);
    async function start() {
        await fireEvent.click(button()!);
        await waitFor(() => expect(bar()).not.toBeNull());
    }
    async function pick(name: string) {
        await start();
        await fireEvent.click(await card(name), { detail: 1 });
    }

    it.each([
        ["a phone", 390, true],
        ["a tablet", 1200, true],
        ["a narrow window of a computer", 390, false],
    ])("is there on %s", async (_, width, mobile) => {
        await show(width, mobile);

        expect(button()).toBeVisible();
    });

    it("is not there in a wide window of a computer", async () => {
        await show(1200, false);

        expect(button()).toBeNull();
    });

    it("starts the selection with nothing picked, where Move and Delete do nothing", async () => {
        const made = await show(390, true);

        await start();

        expect(within(bar()!).getByText("0 selected")).toBeVisible();
        expect(tool("Move")).toBeDisabled();
        expect(tool("Delete")).toBeDisabled();
        await key("Delete");
        expect(question(made)).toBeFalsy();
    });

    it("picks a card with the next tap, and keeps the mode when the last goes", async () => {
        const made = await show(390, true);

        await pick("Clay pots");

        expect(picked()).toEqual(["Clay pots"]);
        expect(opened(made)?.kind).toBe("library");
        await fireEvent.click(await card("Clay pots"), { detail: 1 });
        expect(picked()).toEqual([]);
        expect(within(bar()!).getByText("0 selected")).toBeVisible();
    });

    it("ends with Close", async () => {
        await show(390, true);
        await start();

        await fireEvent.click(tool("Close"));

        expect(bar()).toBeNull();
    });

    it("ends with the back gesture of Android, and stays on the page", async () => {
        const made = await show(390, true);
        await start();
        await waitFor(() => expect(android.back).not.toBeNull());

        android.back!();

        await waitFor(() => expect(bar()).toBeNull());
        expect(opened(made)?.kind).toBe("library");
    });

    it("ends with the back gesture of Android on a wide tablet", async () => {
        android.back = null;
        const made = await show(1200, true);
        await start();
        await waitFor(() => expect(android.back).not.toBeNull());

        android.back!();

        await waitFor(() => expect(bar()).toBeNull());
        expect(opened(made)?.kind).toBe("library");
    });

    it("ends after a delete", async () => {
        const made = await show(390, true);
        await pick("Clay pots");

        await fireEvent.click(tool("Delete"));
        await waitFor(() => expect(question(made)).toBeTruthy());
        question(made)!.answer(true, "");

        await waitFor(() => expect(bar()).toBeNull());
    });

    it("stays when the delete is not wanted", async () => {
        const made = await show(390, true);
        await pick("Clay pots");

        await fireEvent.click(tool("Delete"));
        await waitFor(() => expect(question(made)).toBeTruthy());
        question(made)!.answer(false, "");
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(picked()).toEqual(["Clay pots"]);
    });

    it("ends after the only picked card is deleted from its menu", async () => {
        const made = await show(390, true);
        await pick("Clay pots");

        await fireEvent.contextMenu(await card("Clay pots"));
        await waitFor(() => expect(labels(made)).toContain("Deselect"));
        choose(made, "Delete");
        await waitFor(() => expect(question(made)).toBeTruthy());
        question(made)!.answer(true, "");

        await waitFor(() => expect(bar()).toBeNull());
    });

    it("ends after a move", async () => {
        const made = await show(390, true);
        await pick("Clay pots");

        await fireEvent.click(tool("Move"));
        await toTop();

        await waitFor(() => expect(bar()).toBeNull());
    });

    it("keeps the picking when the folder window is closed", async () => {
        const made = await show(390, true);
        await pick("Clay pots");

        await fireEvent.click(tool("Move"));
        await fireEvent.click(await screen.findByRole("button", { name: "Back" }));

        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(picked()).toEqual(["Clay pots"]);
        // Nothing runs any more, so the picking can go on.
        await fireEvent.click(await card("Moon table"), { detail: 1 });
        expect(picked()).toEqual(["Clay pots", "Moon table"]);
    });

    it("moves all picked from the menu of a picked card", async () => {
        const made = await show(1200, true);
        await pick("Clay pots");
        await fireEvent.click(await card("Moon table"), { detail: 1 });

        await fireEvent.contextMenu(await card("Clay pots"));
        await waitFor(() => expect(labels(made)).toContain("Move to..."));
        choose(made, "Move to...");
        expect(await screen.findByText("Move 2 artifacts")).toBeInTheDocument();
        await toTop();

        await waitFor(() => expect(bar()).toBeNull());
        expect((await made.api.listArtifacts(REPO)).map((one) => one.path)).toEqual(
            expect.arrayContaining(["Clay pots.html", "Moon table.html"]),
        );
    });
});

describe("the bar of a hidden tab", () => {
    it.each([
        [true, "selection"],
        [false, null],
    ])("counts as a bar of the screen only when it shows (%s)", (shown, mark) => {
        const nothing = () => {};
        render(SelectionBar, {
            count: 1,
            sets: 0,
            files: 0,
            shown,
            onall: nothing,
            onmove: nothing,
            ondelete: nothing,
            onclose: nothing,
        });
        expect(screen.getByRole("toolbar").getAttribute("data-bar")).toBe(mark);
    });
});
