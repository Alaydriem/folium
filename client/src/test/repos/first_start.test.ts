import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import { AppStore } from "../../js/app/services/AppStore";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

// The back gesture of Android, as the window would hand it to the page.
const android = vi.hoisted(() => ({ back: null as null | (() => void) }));
vi.mock("@tauri-apps/api/app", async (original) => ({
    ...(await original<object>()),
    onBackButtonPress: async (back: () => void) => {
        android.back = back;
        return { unregister: async () => void (android.back = null) };
    },
}));

const HEADING = "Start your notebook";

const start = async (mobile = false, width = 0) => {
    if (width) vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
    const world = new World(mobile);
    await world.api.removeRepo(FakeApi.REPO_ID);
    render(AppShell, { props: { services: world.services } });
    await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    await screen.findByRole("heading", { name: HEADING });
    return world;
};
const cards = () => screen.getAllByRole("heading", { level: 2 }).map((card) => card.textContent);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const create = async (name: string) => {
    await press("Start a notebook");
    await fireEvent.input(screen.getByLabelText("Name"), { target: { value: name } });
    const button = screen.getByRole("button", { name: "Create" });
    await waitFor(() => expect(button).toBeEnabled());
    await fireEvent.click(button);
};

describe("the first start", () => {
    beforeEach(() => World.clear());
    afterEach(() => vi.restoreAllMocks());

    // The order on the screen is also the order of the Tab key and of a screen reader.
    it.each([
        ["a phone asks before the three ways", 390, true],
        ["a wide window asks after them", 1280, false],
    ])("%s", async (_, width, before) => {
        await start(false, width);
        const question = await screen.findByText("Share anonymous usage data?");
        const way = screen.getByRole("button", { name: "Start a notebook" });

        const follows = question.compareDocumentPosition(way) & Node.DOCUMENT_POSITION_FOLLOWING;

        expect(!!follows).toBe(before);
    });

    it("offers Start, then Clone, then Open, and asks for no name first", async () => {
        const world = new World();
        world.api.identity = { name: null, email: null };
        await world.api.removeRepo(FakeApi.REPO_ID);
        render(AppShell, { props: { services: world.services } });
        await screen.findByRole("heading", { name: HEADING });

        expect(screen.queryByRole("heading", { name: "Your name and email address" })).toBeNull();
        expect(cards()).toEqual(["Start a notebook", "Clone a notebook", "Open a folder"]);
        screen.getByText(
            "A notebook for living ideas. It is one folder of notes and artifacts, " +
                "and it is yours.",
        );
        screen.getByText("A new, empty one on this PC.");
        screen.getByText("Copy one that you keep on a git server.");
        screen.getByText("Use notes that are already on this PC.");
        screen.getByRole("button", { name: "Choose folder" });
        expect(screen.queryByRole("button", { name: "Back to your notebooks" })).toBeNull();
    });

    it("has two cards where no folder can be picked", async () => {
        await start(true);

        expect(cards()).toEqual(["Start a notebook", "Clone a notebook"]);
        screen.getByText("A new, empty one on this device.");
    });

    it("opens the clone form with an empty address", async () => {
        await start();

        await press("Clone");

        const form = await screen.findByRole("dialog", { name: "Clone a notebook" });
        expect(within(form).getByLabelText("Address")).toHaveValue("");
    });

    it("shows the way back to the notebooks of a backup only when some wait", async () => {
        const world = new World();
        await world.api.removeRepo(FakeApi.REPO_ID);
        world.api.waitingRepos.push({
            id: "shed",
            name: "Shed",
            address: "https://git.example.com/sample/shed.git",
            color: "Green",
            dye: null,
            icon: null,
        });
        render(AppShell, { props: { services: world.services } });
        await fireEvent.click(
            await screen.findByRole("button", { name: "Set up another notebook" }),
        );

        await screen.findByRole("heading", { name: HEADING });
        screen.getByRole("button", { name: "Back to your notebooks" });
    });

    it("makes a notebook from a name and opens a note on a wide window", async () => {
        const world = await start();

        await create("Garden");

        await screen.findByRole("tab", { name: "Untitled" });
        expect(get(world.services.repos.repos)[0].name).toBe("Garden");
        expect(get(world.services.overlays.store.question)).toBeNull();
    });

    it("makes a notebook from a name and shows the ready page on a phone", async () => {
        // The question about notifications is not part of this.
        await (await AppStore.load()).set("notices_asked", true);
        const world = await start(true, 400);

        await create("Garden");

        await screen.findByRole("heading", { name: "Your notebook is ready" });
        screen.getByText("Tap the plus and write your first note.");
        expect(get(world.services.overlays.store.question)).toBeNull();
        expect(screen.queryByText("This notebook has no files yet.")).toBeNull();
    });

    it("puts the cursor in the first note, with quiet words that are never saved", async () => {
        const world = await start();

        await create("Garden");

        const words = "Write your first note here.";
        await waitFor(() => expect(document.querySelector(".cm-placeholder")).not.toBeNull());
        expect(document.querySelector(".cm-placeholder")).toHaveTextContent(words);
        const text = document.querySelector<HTMLElement>(".cm-content")!;
        await waitFor(() => expect(text).toHaveFocus());
        const [made] = await world.api.listRepos();
        expect((await world.api.openDocument(made.id, "Untitled.md")).text).toBe("");

        const view = EditorView.findFromDOM(text)!;
        view.dispatch({ changes: { from: 0, insert: "a" }, userEvent: "input.type" });

        expect(document.querySelector(".cm-placeholder")).toBeNull();
    });

    it("shows no such words once the notebook has another file", async () => {
        const world = await start();
        await create("Garden");
        await waitFor(() => expect(document.querySelector(".cm-placeholder")).not.toBeNull());
        const [made] = await world.api.listRepos();

        await world.api.createNote(made.id, null, "Beans");

        await waitFor(() => expect(document.querySelector(".cm-placeholder")).toBeNull());
    });

    it("goes back from the form to the cards", async () => {
        await start();
        await press("Start a notebook");
        expect(screen.queryByRole("heading", { name: HEADING })).toBeNull();

        const form = screen.getByRole("button", { name: "Create" }).closest("form")!;
        await fireEvent.click(within(form).getAllByRole("button", { name: "Back" })[0]);

        await screen.findByRole("heading", { name: HEADING });
    });
});

describe("the back gesture on the form of a phone", () => {
    beforeEach(() => World.clear());
    afterEach(() => vi.restoreAllMocks());

    it("goes back to the cards", async () => {
        android.back = null;
        await start(true, 400);
        await press("Start a notebook");

        await waitFor(() => expect(android.back).not.toBeNull());
        android.back!();

        await screen.findByRole("heading", { name: HEADING });
    });
});

describe("the settings of the device", () => {
    beforeEach(() => World.clear());

    it("start, clone and open a notebook, in this order", async () => {
        const world = new World();
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.openSettings(null);
        const names = ["Start a notebook", "Clone a notebook", "Open a folder"];
        const buttons = await Promise.all(
            names.map((name) => screen.findByRole("button", { name })),
        );

        expect(buttons[0].compareDocumentPosition(buttons[1])).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
        expect(buttons[1].compareDocumentPosition(buttons[2])).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );

        await fireEvent.click(buttons[0]);
        const form = await screen.findByRole("dialog", { name: "Start a notebook" });
        await fireEvent.input(within(form).getByLabelText("Name"), {
            target: { value: "Shed" },
        });
        const make = within(form).getByRole("button", { name: "Create" });
        await waitFor(() => expect(make).toBeEnabled());
        await fireEvent.click(make);

        await screen.findByRole("tab", { name: "Untitled" });
        const made = get(world.services.repos.repos).find((repo) => repo.name === "Shed")!;
        expect(TabState.target(world.services.tabs.activeTab())).toEqual(
            expect.objectContaining({ kind: "note", repoId: made.id, path: "Untitled.md" }),
        );
        expect(get(world.services.overlays.store.question)).toBeNull();
        expect(screen.queryByRole("dialog", { name: "Start a notebook" })).toBeNull();
    });
});
