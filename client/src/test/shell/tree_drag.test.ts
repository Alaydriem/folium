import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import DragLabel from "../../components/shell/DragLabel.svelte";
import FileTree from "../../components/shell/FileTree.svelte";
import { TreeDrag } from "../../js/app/files/TreeDrag";
import { FakeDrop } from "../app/files/fake_drop";
import { FakeApi } from "../fake_api";
import { World } from "./world";

const REPO = FakeApi.REPO_ID;

describe("a row of the file list that is dragged", () => {
    let world: World;

    const row = (name: string) => screen.getByRole("treeitem", { name });
    const find = (name: string) => screen.queryByRole("treeitem", { name });
    const list = () => screen.getByRole("tree", { name: /^Files/ });
    const label = () => screen.queryByTestId("drag-label");
    const open = () => get(world.services.tree.openFolders)[REPO] ?? [];
    const paths = async () => (await world.api.listTree(REPO)).map((entry) => entry.path);
    const carried = () => ({
        types: [TreeDrag.TYPE],
        setData: () => {},
        getData: () => "",
        setDragImage: vi.fn(),
    });
    let data: ReturnType<typeof carried>;

    // A drag event of this page has no pointer of its own.
    const send = async (at: Element | Window, type: string, more: object = {}) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(event, { dataTransfer: data, clientX: 40, clientY: 200, ...more });
        at.dispatchEvent(event);
        await tick();
        return event;
    };
    const wait = async (ms: number) => {
        vi.advanceTimersByTime(ms);
        await tick();
    };
    const fake = () =>
        vi.useFakeTimers({
            toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
        });

    const show = async () => {
        await world.services.tree.start();
        await world.services.repos.start();
        await world.services.tree.load(REPO);
        return render(FileTree, { props: { services: world.services, repoId: REPO } });
    };
    const showWindow = async () => {
        await world.services.repos.start();
        await world.services.repos.select(REPO);
        world.services.tree.toggle(REPO, "Beds", true);
        render(AppShell, { props: { services: world.services } });
        await screen.findByRole("treeitem", { name: "Water plan" });
    };

    beforeEach(async () => {
        await World.clear();
        world = new World();
        data = carried();
        world.api.changeOnDisk(REPO, "Beds/Water plan.md", "");
        world.api.changeOnDisk(REPO, "Plants/Climbers/Ivy.md", "");
    });

    afterEach(() => {
        TreeDrag.shared.end();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("the_label_follows", async () => {
        world.services.tree.toggle(REPO, "Plants", true);
        world.services.tree.toggle(REPO, "Plants/Climbers", true);
        await showWindow();
        expect(label()).not.toBeInTheDocument();

        await send(row("Water plan"), "dragstart");
        expect(data.setDragImage).toHaveBeenCalled();
        expect(row("Water plan")).toHaveClass("moving");

        await send(row("Climbers"), "dragover");
        expect(label()).toHaveTextContent("Water plan");
        expect(label()).toHaveTextContent("to Climbers");
        await send(row("Ivy"), "dragover", { clientX: 60, clientY: 260 });
        expect(label()).toHaveTextContent("to Climbers");
        expect(label()?.getAttribute("style")).toContain("left: 66px");

        // Its own folder, and the page, take nothing.
        await send(row("Beds"), "dragover");
        expect(label()).toHaveTextContent("Water plan");
        expect(label()).not.toHaveTextContent("to ");
        await send(row("Climbers"), "dragover");
        await send(document.body, "dragover");
        expect(label()).not.toHaveTextContent("to ");

        const empty = screen.getByRole("tree", { name: /^Files/ });
        await send(empty, "dragover");
        expect(label()).toHaveTextContent("to the top of the notebook");
        await send(document.body, "dragover");
        await send(document.querySelector("[data-notebook]")!, "dragover");
        expect(label()).toHaveTextContent("to the top of the notebook");

        await send(row("Water plan"), "dragend");
        expect(label()).not.toBeInTheDocument();
        expect(row("Water plan")).not.toHaveClass("moving");
    });

    it("shows no label for files from outside Folium, and opens no folder for them", async () => {
        await showWindow();
        fake();
        data = new FakeDrop(FakeDrop.file("leaf.png")).data as never;

        await send(row("Plants"), "dragover");
        await wait(800);

        expect(label()).not.toBeInTheDocument();
        expect(open()).not.toContain("Plants");
        expect(row("Plants")).toHaveAttribute("data-drop-target");
    });

    it("the_dragged_row_stays_drawn", async () => {
        for (let at = 0; at < 90; at++) {
            world.api.changeOnDisk(REPO, `Item ${String(at).padStart(2, "0")}.md`, "");
        }
        await show();
        await send(row("Item 00"), "dragstart");

        list().scrollTop = 2400;
        await fireEvent.scroll(list());

        expect(find("Item 01")).not.toBeInTheDocument();
        expect(row("Item 00")).toBeInTheDocument();
        await send(row("Item 00"), "dragend");
        expect(find("Item 00")).not.toBeInTheDocument();
    });

    it("moves into a folder that was closed and out of view when the drag began", async () => {
        await show();
        world.services.tree.toggle(REPO, "Beds", true);
        await tick();
        expect(find("Climbers")).not.toBeInTheDocument();
        fake();

        await send(row("Water plan"), "dragstart");
        await send(row("Plants"), "dragover");
        await wait(700);
        await send(row("Climbers"), "dragover");
        await wait(700);
        expect(row("Climbers")).toHaveAttribute("aria-expanded", "true");
        await send(row("Ivy"), "dragover");
        await send(row("Ivy"), "drop");
        await send(row("Water plan"), "dragend");
        vi.useRealTimers();

        await waitFor(async () => expect(await paths()).toContain("Plants/Climbers/Water plan.md"));
        expect(open()).toEqual(expect.arrayContaining(["Plants", "Plants/Climbers"]));
    });

    it("drops into the folder that was named last, when the rows have moved", async () => {
        world.services.tree.toggle(REPO, "Beds", true);
        world.services.tree.toggle(REPO, "Plants", true);
        await show();

        await send(row("Water plan"), "dragstart");
        await send(row("Climbers"), "dragover");
        await send(row("Plants"), "drop");
        await send(row("Water plan"), "dragend");

        await waitFor(async () => expect(await paths()).toContain("Plants/Climbers/Water plan.md"));
    });

    it("closes what opened by waiting when the drag ends or leaves the list", async () => {
        world.services.tree.toggle(REPO, "Beds", true);
        await show();
        fake();
        await send(row("Water plan"), "dragstart");

        await send(row("Plants"), "dragover");
        await wait(700);
        expect(open()).toContain("Plants");
        // From one row to another is not a way out.
        await send(row("Plants"), "dragleave", { relatedTarget: row("Beds") });
        expect(open()).toContain("Plants");
        await send(row("Plants"), "dragleave", { relatedTarget: document.body });
        expect(open()).not.toContain("Plants");

        await send(row("Plants"), "dragover");
        await wait(700);
        // Escape ends a drag with no drop.
        await send(row("Water plan"), "dragend");
        expect(open()).toEqual(["Beds"]);

        await send(row("Water plan"), "dragstart");
        await send(row("Plants"), "dragover");
        await send(row("Water plan"), "dragend");
        await wait(700);
        expect(open()).toEqual(["Beds"]);
    });

    it("scrolls at the edge of the list until the drag ends", async () => {
        world.services.tree.toggle(REPO, "Beds", true);
        await show();
        list().getBoundingClientRect = () => new DOMRect(0, 0, 250, 300);
        fake();
        await send(row("Water plan"), "dragstart");

        await send(row("Plants"), "dragover", { clientY: 295 });
        await wait(160);
        const reached = list().scrollTop;
        expect(reached).toBeGreaterThan(0);

        await send(row("Water plan"), "dragend");
        await wait(160);
        expect(list().scrollTop).toBe(reached);
    });

    it("ends the drag when sync takes the dragged row away", async () => {
        world.services.tree.toggle(REPO, "Beds", true);
        await show();
        render(DragLabel);
        await send(row("Water plan"), "dragstart");
        fake();
        await send(row("Plants"), "dragover");
        await wait(700);
        expect(open()).toContain("Plants");
        await send(row("Climbers"), "dragover");
        vi.useRealTimers();

        await world.api.deleteEntry(REPO, "Beds/Water plan.md");

        await waitFor(() => expect(find("Water plan")).not.toBeInTheDocument());
        await waitFor(() => expect(label()).not.toBeInTheDocument());
        expect(open()).not.toContain("Plants");
        // The wait for the folder under the pointer ended with the drag.
        await new Promise((done) => setTimeout(done, 750));
        expect(open()).not.toContain("Plants/Climbers");
        world.api.changeOnDisk(REPO, "Beds/Water plan.md", "");
        expect(await screen.findByRole("treeitem", { name: "Water plan" })).not.toHaveClass(
            "moving",
        );
    });

    it("opens no folder inside the folder that is dragged", async () => {
        world.services.tree.toggle(REPO, "Plants", true);
        await show();
        fake();
        await send(row("Plants"), "dragstart");

        await send(row("Climbers"), "dragover");
        await wait(800);

        expect(open()).toEqual(["Plants"]);
        await send(row("Plants"), "dragend");
    });
});
