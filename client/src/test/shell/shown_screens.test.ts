import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TabTarget } from "../../components/shell/TabTarget";
import { TabState } from "../../components/shell/TabState";
import { CodeKeysState } from "../../js/app/code/CodeKeysState";
import { FormatBarState } from "../../js/app/editor/FormatBarState";
import { NoteLeave } from "../../js/app/editor/NoteLeave";
import { GraphCanvas } from "../../js/app/graph/GraphCanvas";
import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
import { FakeApi } from "../fake_api";
import { mockInvoke } from "../tauri";
import ShownHarness from "./ShownHarness.svelte";
import { World } from "./world";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "windows" }));

const REPO = FakeApi.REPO_ID;
const SET = "Plot";

async function open(
    target: TabTarget,
    shown = true,
    active = false,
    { world = new World(), then }: { world?: World; then?: TabTarget } = {},
) {
    world.api.changeOnDisk(REPO, "Beds.md", "Peas by the wall.");
    world.api.changeOnDisk(REPO, "tools/water.py", "print('water')\n");
    world.api.changeOnDisk(REPO, "art/page.html", "<p>Clock</p>");
    world.api.changeOnDisk(REPO, `${SET}/a.png`, "a");
    world.api.changeOnDisk(REPO, `${SET}/b.png`, "b");
    mockInvoke({
        artifact_access: () => ({ url: "about:blank", external: false, restart: false }),
        artifact_storage_all: () => ({}),
    });
    await world.services.repos.load();
    await world.services.tree.load(REPO);
    await world.services.tabs.open(target);
    const tabId = world.services.tabs.activeTab()!.id;
    // Another tab comes into use, as the other side of a split has it.
    if (then) await world.services.tabs.open(then, { newTab: true });
    const props = { services: world.services, tabId, target, shown, active };
    const view = render(ShownHarness, { props });
    const turn = (next: { shown: boolean; active: boolean }) => view.rerender(next);
    return { world, turn, tabId };
}

const note: TabTarget = { kind: "note", repoId: REPO, path: "Beds.md" };
const page: TabTarget = { kind: "artifact", repoId: REPO, path: "art/page.html" };
const picture: TabTarget = { kind: "image", repoId: REPO, path: `${SET}/a.png`, set: SET };
const code: TabTarget = { kind: "code", repoId: REPO, path: "tools/water.py" };

const settled = () => new Promise((done) => setTimeout(done, 20));
const text = () => document.querySelector(".cm-content")?.textContent;
const path = (world: World) => TabState.target(world.services.tabs.activeTab())?.path;

beforeEach(() => World.clear());
afterEach(() => vi.restoreAllMocks());

describe("the token of a setup", () => {
    const token = () => screen.getByLabelText<HTMLInputElement>("Access token");

    it("stays while the page is on screen, and goes when it is not", async () => {
        const world = new World();
        const { id } = await world.api.addRepo({ kind: "New", root: "C:/samples/Garden" });
        const { turn } = await open({ kind: "setup", repoId: id }, true, true, { world });
        await fireEvent.input(await screen.findByRole("textbox", { name: "Address" }), {
            target: { value: "https://git.example.com/you/garden.git" },
        });
        await fireEvent.input(token(), { target: { value: "made-up-token" } });

        await turn({ shown: true, active: false });
        await settled();
        expect(token()).toHaveValue("made-up-token");

        await turn({ shown: false, active: false });
        await vi.waitFor(() => expect(token()).toHaveValue(""));
    });
});

describe("a note beside the side in use", () => {
    it("shows the new text of a note that changes on the disk", async () => {
        const { world } = await open(note);
        await vi.waitFor(() => expect(text()).toContain("Peas by the wall."));

        await vi.waitFor(() => {
            world.api.changeOnDisk(REPO, "Beds.md", "Beans by the gate.");
            expect(text()).toContain("Beans by the gate.");
        });
        expect(document.querySelector(".screen")).not.toHaveAttribute("hidden");
    });

    it("is not left until it goes off screen", async () => {
        const { turn } = await open(note, true, true);
        await vi.waitFor(() => expect(text()).toContain("Peas"));
        const left = vi.spyOn(NoteLeave.prototype, "leave");

        await turn({ shown: true, active: false });
        await settled();
        expect(left).not.toHaveBeenCalled();

        await turn({ shown: false, active: false });
        await settled();
        expect(left).toHaveBeenCalledTimes(1);
    });

    it("leaves the format bar to the note in use", async () => {
        const { turn } = await open(note);
        await vi.waitFor(() => expect(text()).toContain("Peas"));
        expect(get(FormatBarState.current)).toBeNull();

        await turn({ shown: true, active: true });
        await vi.waitFor(() => expect(get(FormatBarState.current)).not.toBeNull());
    });
});

describe("a setup page beside the side in use", () => {
    it("says what to do", async () => {
        const world = new World();
        const { id } = await world.api.addRepo({ kind: "New", root: "C:/samples/Garden" });

        await open({ kind: "setup", repoId: id }, true, false, { world });

        expect(await screen.findByRole("textbox", { name: "Address" })).toBeVisible();
    });
});

describe("the graph beside a note", () => {
    const dock = () => document.querySelector(".dock")!;

    afterEach(() => NoteGraphRequests.shared.close(REPO, "Beds.md"));

    it.each([
        [586, true],
        [648, false],
    ])("in a room of %i px lies over the note: %s", async (width, over) => {
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
        await open(note, true, true);
        await vi.waitFor(() => expect(text()).toContain("Peas"));
        expect(dock()).not.toHaveAttribute("data-over");

        NoteGraphRequests.shared.toggle(REPO, "Beds.md");

        expect(
            await screen.findByRole("complementary", { name: "Graph of this note" }),
        ).toBeVisible();
        expect(dock().hasAttribute("data-over")).toBe(over);
    });
});

describe("a text file beside the side in use", () => {
    it("is not left until it goes off screen, and takes no keys of the row", async () => {
        const { turn } = await open(code, true, true);
        await vi.waitFor(() => expect(get(CodeKeysState.current)).not.toBeNull());
        const left = vi.spyOn(NoteLeave.prototype, "leave");

        await turn({ shown: true, active: false });
        await vi.waitFor(() => expect(get(CodeKeysState.current)).toBeNull());
        expect(left).not.toHaveBeenCalled();

        await turn({ shown: false, active: false });
        await settled();
        expect(left).toHaveBeenCalledTimes(1);
    });
});

describe("an artifact beside the side in use", () => {
    it("draws its page", async () => {
        await open(page);

        expect(await screen.findByTitle("page.html")).toBeVisible();
    });

    it("has its full view only while in use, and Escape does not end it", async () => {
        const { turn } = await open(page, true, true);
        const full = () => screen.queryByRole("button", { name: "Exit full screen" });
        await fireEvent.click(await screen.findByRole("button", { name: "Full screen" }));
        const frame = screen.getByTitle("page.html");

        await turn({ shown: true, active: false });
        expect(full()).toBeNull();
        expect(document.querySelector(".artifact-screen")).not.toHaveClass("full");
        await fireEvent.keyDown(window, { key: "Escape" });
        await turn({ shown: true, active: true });

        expect(full()).toBeVisible();
        expect(screen.getByTitle("page.html")).toBe(frame);
    });
});

describe("the focus of a screen that is no longer in use", () => {
    const host = () => document.querySelector<HTMLElement>(".screen")!;
    const editor = () => document.querySelector<HTMLElement>(".cm-content")!;

    it("leaves the screen", async () => {
        const { turn } = await open(note, true, true);
        await vi.waitFor(() => expect(text()).toContain("Peas"));
        editor().focus();
        expect(host()).toContainElement(document.activeElement as HTMLElement);

        await turn({ shown: true, active: false });

        expect(host()).not.toContainElement(document.activeElement as HTMLElement);
    });

    it("leaves the frame of an artifact", async () => {
        const { turn } = await open(page, true, true);
        const frame = await screen.findByTitle("page.html");
        frame.focus();
        expect(document.activeElement).toBe(frame);

        await turn({ shown: true, active: false });

        expect(document.activeElement).not.toBe(frame);
    });

    it("stays where the person put it outside the screen", async () => {
        const { turn } = await open(note, true, true);
        await vi.waitFor(() => expect(text()).toContain("Peas"));
        const other = document.body.appendChild(document.createElement("textarea"));
        editor().focus();
        other.focus();

        await turn({ shown: true, active: false });

        expect(document.activeElement).toBe(other);
        other.remove();
    });

    it("stays in a screen that is in use", async () => {
        const { turn } = await open(page, true, true);
        const button = await screen.findByRole("button", { name: "Reload" });
        button.focus();

        await turn({ shown: true, active: true });
        await settled();

        expect(document.activeElement).toBe(button);
    });
});

describe("a file of a set beside the side in use", () => {
    it("does not step with the arrow keys", async () => {
        const { world, turn } = await open(picture);
        const row = (await screen.findByRole("button", { name: "Next" })).closest("div")!;
        expect(row).not.toHaveAttribute("data-bar");

        await fireEvent.keyDown(window, { key: "ArrowRight" });
        await settled();
        expect(path(world)).toBe(`${SET}/a.png`);

        await turn({ shown: true, active: true });
        await fireEvent.keyDown(window, { key: "ArrowRight" });
        await vi.waitFor(() => expect(path(world)).toBe(`${SET}/b.png`));
    });
});

describe("other pages beside the side in use", () => {
    it("answers no key in the library", async () => {
        const { turn } = await open({ kind: "library", repoId: REPO });
        await screen.findByRole("button", { name: /^page/ });

        await fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });
        expect(screen.queryByRole("toolbar")).toBeNull();

        await turn({ shown: true, active: true });
        await fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });
        const bar = await screen.findByRole("toolbar");
        expect(bar).toHaveAttribute("data-bar", "selection");

        await turn({ shown: true, active: false });
        expect(bar).toBeVisible();
        expect(bar).not.toHaveAttribute("data-bar");
    });

    it("reads the versions of a note", async () => {
        await open({ kind: "versions", repoId: REPO, path: "Beds.md" });

        expect(await screen.findByRole("list", { name: "Versions" })).toBeVisible();
    });

    it("opens the note in its own tab after a version is brought back", async () => {
        const versions: TabTarget = { kind: "versions", repoId: REPO, path: "Beds.md" };
        const seeds: TabTarget = { kind: "note", repoId: REPO, path: "tools/water.py" };
        const { world, tabId } = await open(versions, true, false, { then: seeds });
        const used = world.services.tabs.activeTab()!.id;
        const list = await screen.findByRole("list", { name: "Versions" });
        await fireEvent.click(within(list).getAllByRole("button")[1]);

        await fireEvent.click(
            await screen.findByRole("button", { name: "Bring back this version" }),
        );

        const at = (id: string) =>
            TabState.target(get(world.services.tabs.state).tabs.find((tab) => tab.id === id));
        await vi.waitFor(() => expect(at(tabId)?.kind).toBe("note"));
        expect(world.services.tabs.activeTab()!.id).toBe(used);
        expect(at(used)).toEqual(seeds);
    });

    it("closes its own tab when the delete warning is put off", async () => {
        const world = new World();
        world.api.setSyncState(REPO, {
            kind: "NeedsYou",
            author_missing: false,
            deletions: { incoming: true, count: 61, still_on_disk: 0, folders: [], rule: null },
            conflicts: [],
        });
        const sync: TabTarget = { kind: "sync", repoId: REPO };
        const { tabId } = await open(sync, true, false, { world, then: note });
        const used = world.services.tabs.activeTab()!.id;

        await fireEvent.click(await screen.findByRole("button", { name: "Decide later" }));

        const ids = () => get(world.services.tabs.state).tabs.map((tab) => tab.id);
        await vi.waitFor(() => expect(ids()).not.toContain(tabId));
        expect(ids()).toContain(used);
    });

    it("reads the history", async () => {
        await open({ kind: "history", repoId: REPO });

        expect(await screen.findByText(/Update 2 files/)).toBeVisible();
    });

    it("draws the graph", async () => {
        const drawing = vi.spyOn(GraphCanvas.prototype, "setActive");
        await open({ kind: "graph", repoId: REPO });

        await vi.waitFor(() => expect(drawing).toHaveBeenLastCalledWith(true));
    });
});
