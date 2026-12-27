import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it } from "vitest";
import { get } from "svelte/store";
import FileTree from "../../components/shell/FileTree.svelte";
import { TabState } from "../../components/shell/TabState";
import { FakeApi } from "../fake_api";
import { World } from "./world";

const REPO = FakeApi.REPO_ID;

describe("file tree", () => {
    let world: World;

    const row = (name: string) => screen.getByRole("treeitem", { name });
    const show = async () => {
        await world.services.tree.start();
        await world.services.repos.start();
        await world.services.tree.load(REPO);
        return render(FileTree, { props: { services: world.services, repoId: REPO } });
    };
    const add = async (path: string, text = "") => world.api.changeOnDisk(REPO, path, text);

    beforeEach(async () => {
        await World.clear();
        world = new World();
        await add("Alpha/one.md");
        await add("Alpha/two.md");
        await add("Zulu.md");
    });

    it("shows what is inside a folder only when it is open, and remembers it", async () => {
        const view = await show();
        expect(screen.queryByRole("treeitem", { name: "one" })).toBeNull();
        await fireEvent.click(row("Alpha"));
        expect(row("one")).toBeInTheDocument();
        await world.services.tree.saved();
        view.unmount();
        world = new World();
        await add("Alpha/one.md");
        await show();
        await waitFor(() => expect(row("one")).toBeInTheDocument());
    });

    it("moves with the arrows and opens a folder with them", async () => {
        await show();
        row("Alpha").focus();
        await fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
        await fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
        await waitFor(() => expect(row("one")).toHaveFocus());
        await fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
        await waitFor(() => expect(row("two")).toHaveFocus());
        await fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
        await waitFor(() => expect(row("Alpha")).toHaveFocus());
    });

    it("opens a file in the tab, and in a new tab with Ctrl", async () => {
        await show();
        await fireEvent.click(row("Zulu"));
        await fireEvent.click(row("Alpha"));
        await fireEvent.click(row("one"), { ctrlKey: true });
        await waitFor(() => expect(get(world.services.tabs.state).tabs).toHaveLength(2));
        expect(TabState.target(world.services.tabs.activeTab())?.path).toBe("Alpha/one.md");
    });

    it("draws only the rows that are in view", async () => {
        for (let index = 0; index < 5000; index += 1) await add(`note ${index}.md`);
        await show();
        expect(screen.getAllByRole("treeitem").length).toBeLessThan(80);
    });

    it("keeps the row, its focus and its open menu when another note changes", async () => {
        await show();
        const before = row("Zulu");
        before.focus();
        await fireEvent.contextMenu(before);
        await add("Alpha/three.md");
        await add("Beta.md");
        await waitFor(() => expect(row("Beta")).toBeInTheDocument());
        expect(row("Zulu")).toBe(before);
        expect(before).toHaveAttribute("data-menu-open");
    });

    it("moves a file that is dragged to a folder", async () => {
        await show();
        const data = new Map<string, string>();
        const dataTransfer = {
            setData: (type: string, value: string) => data.set(type, value),
            getData: (type: string) => data.get(type) ?? "",
            get types() {
                return [...data.keys()];
            },
        };
        await fireEvent.dragStart(row("Zulu"), { dataTransfer });
        await fireEvent.dragOver(row("Alpha"), { dataTransfer });
        await fireEvent.drop(row("Alpha"), { dataTransfer });
        await waitFor(async () => {
            const tree = await world.api.listTree(REPO);
            expect(tree.map((entry) => entry.path)).toContain("Alpha/Zulu.md");
        });
    });

    it("counts the notes and artifacts below a folder, and shows no count of zero", async () => {
        await add("Maps/dig.html");
        await add("Maps/old/north.html");
        await add("Pictures/leaf.png");
        await show();
        expect(row("Maps")).toHaveAccessibleDescription("2");
        expect(row("Pictures")).not.toHaveAccessibleDescription();
    });
});
