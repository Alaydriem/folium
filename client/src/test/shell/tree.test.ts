import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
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

    it("closes again the folders that it opened for a rename that failed", async () => {
        await show();
        await fireEvent.click(row("Alpha"));
        vi.spyOn(world.api, "renameEntry").mockRejectedValue("the name is taken");

        await expect(world.services.tree.relocate(REPO, "Alpha", "Beta", [])).rejects.toBeTruthy();

        expect(get(world.services.tree.openFolders)[REPO]).toEqual(["Alpha"]);
    });

    it("keeps no old name of an open folder after a rename", async () => {
        await show();
        await fireEvent.click(row("Alpha"));

        await world.services.tree.relocate(REPO, "Alpha", "Beta", []);

        expect(get(world.services.tree.openFolders)[REPO]).toEqual(["Beta"]);
    });

    it("shows a new folder closed when a folder of that name was open before", async () => {
        await show();
        world.services.tree.toggle(REPO, "Alpha", true);
        world.services.tree.toggle(REPO, "Alpha/Inner", true);
        world.services.tree.toggle(REPO, "Alpha two", true);

        world.services.tree.forget(REPO, "Alpha");

        expect(get(world.services.tree.openFolders)[REPO]).toEqual(["Alpha two"]);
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

    describe("with big folders short", () => {
        const beds = () => screen.queryAllByRole("treeitem", { name: /^bed / });
        const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
        const short = async (more: Record<string, unknown> = {}) => {
            const view = await show();
            await view.rerender({ short: true, ...more });
            return view;
        };

        beforeEach(async () => {
            for (let index = 1; index <= 21; index += 1) {
                await add(`Beds/bed ${String(index).padStart(2, "0")}.md`);
            }
        });

        it("shows all files of a big folder after a tap, until the folder is closed", async () => {
            await short();
            await fireEvent.click(row("Beds"));
            expect(beds()).toHaveLength(6);

            await fireEvent.click(row("Show 15 more"));

            expect(beds()).toHaveLength(21);
            expect(screen.queryByRole("treeitem", { name: /more$/ })).toBeNull();
            await fireEvent.click(row("Beds"));
            await fireEvent.click(row("Beds"));
            expect(beds()).toHaveLength(6);
            expect(row("Show 15 more")).toBeInTheDocument();
        });

        it("changes no rows for a tap on one of the files that show", async () => {
            await short();
            await fireEvent.click(row("Beds"));

            await fireEvent.click(row("bed 03"));

            await waitFor(() => expect(row("bed 03")).toHaveAttribute("aria-selected", "true"));
            expect(beds()).toHaveLength(6);
        });

        it("keeps a folder whole that a marked file opened, until it is closed", async () => {
            world.services.tree.toggle(REPO, "Beds", true);
            await short();

            world.services.tree.mark(REPO, "Beds/bed 19.md");
            await tick();
            expect(beds()).toHaveLength(21);

            world.services.tree.mark(REPO, "Zulu.md");
            await tick();
            expect(beds()).toHaveLength(21);
            await fireEvent.click(row("Beds"));
            await fireEvent.click(row("Beds"));
            expect(beds()).toHaveLength(6);
        });

        it("cuts nothing without short", async () => {
            await show();
            await fireEvent.click(row("Beds"));

            expect(beds()).toHaveLength(21);
            expect(screen.queryByRole("treeitem", { name: /more$/ })).toBeNull();
        });

        it("takes the keys to the row for more files, and Enter opens it", async () => {
            world.services.tree.toggle(REPO, "Beds", true);
            await short();
            row("bed 06").focus();
            // The list is short, so all of its rows are drawn, in their order.
            const all = screen.getAllByRole("treeitem");
            const after = all[all.indexOf(row("Show 15 more")) + 1];

            await press("ArrowDown");
            await waitFor(() => expect(row("Show 15 more")).toHaveFocus());
            await press("ArrowDown");
            await waitFor(() => expect(after).toHaveFocus());
            await press("ArrowUp");
            await waitFor(() => expect(row("Show 15 more")).toHaveFocus());
            await press("Home");
            await waitFor(() => expect(all[0]).toHaveFocus());
            await press("End");
            await waitFor(() => expect(all.at(-1)).toHaveFocus());

            row("Show 15 more").focus();
            await press("Enter");

            await waitFor(() => expect(row("bed 07")).toHaveFocus());
        });

        it("shows a row at the top or in the middle, also one that was cut away", async () => {
            world.services.tree.toggle(REPO, "Beds", true);
            const view = await short({ inset: 58 });
            const list = screen.getByRole("tree");
            Object.defineProperty(list, "clientHeight", { value: 290 });

            view.component.show("Beds/bed 03.md", "top");
            await tick();
            await waitFor(() => expect(list.scrollTop).toBe(4 * 29 - 58));

            view.component.show("Beds/bed 20.md", "middle");
            await waitFor(() => expect(list.scrollTop).toBe(21 * 29 - (290 - 29) / 2));
        });

        it("tells the folder at the top, only when it changes", async () => {
            world.services.tree.toggle(REPO, "Beds", true);
            const onview = vi.fn();
            await short({ onview, inset: 29 });
            const list = screen.getByRole("tree");
            const scroll = async (y: number) => {
                list.scrollTop = y;
                await fireEvent.scroll(list);
            };
            expect(onview).not.toHaveBeenCalled();

            await scroll(29);
            await scroll(30);
            await scroll(40);

            expect(onview).toHaveBeenCalledTimes(1);
            expect(onview).toHaveBeenLastCalledWith({
                path: "Beds",
                above: [],
                at: 1,
                files: 21,
                cut: true,
            });
            await scroll(0);
            expect(onview).toHaveBeenCalledTimes(2);
            expect(onview).toHaveBeenLastCalledWith(null);
        });
    });
});
