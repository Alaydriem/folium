import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { Menu } from "../../js/app/overlay/Menu";
import { MoveRequests } from "../../js/app/files/MoveRequests";
import { TreeDrag } from "../../js/app/files/TreeDrag";
import { FakeApi } from "../fake_api";
import { World } from "./world";

const REPO = FakeApi.REPO_ID;

describe("several picked rows of the file list", () => {
    let world: World;

    const files = ["Beds/Rose.md", "Beds/Tulip.md", "Drafts/old.md", "Xylem.md", "Yarrow.md"];
    const row = (name: string) => screen.getByRole("treeitem", { name });
    const picked = () => [...get(world.services.tree.picks.state).paths].sort();
    const click = (name: string, keys: MouseEventInit = {}) =>
        fireEvent.click(row(name), { detail: 1, ...keys });
    const bar = () => screen.queryByRole("toolbar", { name: "Selected files" });
    const paths = async () => {
        const all = (await world.api.listTree(REPO)).map((entry) => entry.path);
        return all.filter((path) => files.includes(path.split("/").slice(-2).join("/")));
    };
    const question = () => get(world.services.overlays.store.question);
    const menu = () => get(world.services.overlays.store.menu)!.entries.filter(Menu.isItem);
    const press = (name: string) => fireEvent.click(within(bar()!).getByRole("button", { name }));

    const show = async (mobile = false) => {
        world = new World(mobile);
        for (const path of files) world.api.changeOnDisk(REPO, path, "");
        await world.services.tree.start();
        await world.services.repos.start();
        await world.services.opened.toggle(REPO, true);
        await world.services.tree.load(REPO);
        world.services.tree.toggle(REPO, "Beds", true);
        render(AppShell, { props: { services: world.services } });
        await screen.findByRole("treeitem", { name: "Xylem" });
    };

    beforeEach(() => World.clear());
    afterEach(() => {
        TreeDrag.shared.end();
        vi.restoreAllMocks();
    });

    it("are those from the last pressed row to the one with Shift", async () => {
        await show();
        await click("Rose");
        expect(bar()).toBeNull();

        await click("Drafts", { shiftKey: true });

        expect(picked()).toEqual(["Beds/Rose.md", "Beds/Tulip.md", "Drafts"]);
        expect(within(bar()!).getByRole("status")).toHaveTextContent("3 selected");
        expect(row("Tulip")).toHaveAttribute("aria-selected", "true");
        expect(row("Xylem")).toHaveAttribute("aria-selected", "false");
    });

    it("come and go with Ctrl, which opens no tab, and end with Escape or a press", async () => {
        await show();
        const open = vi.spyOn(world.services.tabs, "open");
        await click("Xylem", { ctrlKey: true });
        await click("Yarrow", { ctrlKey: true });
        await click("Xylem", { ctrlKey: true });
        expect(picked()).toEqual(["Yarrow.md"]);
        expect(open).not.toHaveBeenCalled();

        await fireEvent.keyDown(row("Yarrow"), { key: "Escape" });
        expect(bar()).toBeNull();

        await click("Yarrow", { ctrlKey: true });
        await click("Beds");
        expect(picked()).toEqual(["Yarrow.md"]);
        await click("Xylem");
        expect(picked()).toEqual([]);
        expect(open).toHaveBeenCalledOnce();
    });

    it("open in a new tab with the middle button, which starts no scroll", async () => {
        await show();
        const open = vi.spyOn(world.services.tabs, "open");

        expect(await fireEvent.mouseDown(row("Xylem"), { button: 1 })).toBe(false);
        expect(await fireEvent.mouseDown(row("Xylem"), { button: 0 })).toBe(true);
        await fireEvent(row("Xylem"), new MouseEvent("auxclick", { button: 1, bubbles: true }));

        expect(open).toHaveBeenCalledWith(world.note("Xylem.md"), { newTab: true });
        expect(picked()).toEqual([]);
    });

    it("take what is in a picked folder along, until a row of it is taken out", async () => {
        await show();
        await click("Beds", { ctrlKey: true });
        expect(row("Rose")).toHaveAttribute("aria-selected", "true");
        expect(within(bar()!).getByRole("status")).toHaveTextContent("1 selected");

        await click("Rose", { ctrlKey: true });

        expect(picked()).toEqual([]);
    });

    it("are no longer picked when their folder closes", async () => {
        await show();
        await click("Rose", { ctrlKey: true });
        await click("Xylem", { ctrlKey: true });

        await click("Beds");

        await waitFor(() => expect(picked()).toEqual(["Xylem.md"]));
    });

    it("are deleted with Del after one question, and come back with one Undo", async () => {
        await show();
        const before = await paths();
        await click("Rose", { ctrlKey: true });
        await click("Xylem", { ctrlKey: true });

        await fireEvent.keyDown(row("Xylem"), { key: "Delete" });

        await waitFor(() => expect(question()).not.toBeNull());
        expect(question()!.title).toBe("Delete 2 items?");
        await fireEvent.click(await screen.findByRole("button", { name: "Delete 2 items" }));
        await waitFor(async () =>
            expect(await paths()).toEqual(["Beds/Tulip.md", "Drafts/old.md", "Yarrow.md"]),
        );
        await waitFor(() => expect(bar()).toBeNull());

        await fireEvent.click((await screen.findAllByRole("button", { name: "Undo" })).at(-1)!);
        await waitFor(async () => expect(await paths()).toEqual(before));
    });

    it("have one menu, and another row keeps its own", async () => {
        await show();
        await click("Rose", { ctrlKey: true });
        await click("Xylem", { ctrlKey: true });

        await fireEvent.contextMenu(row("Rose"));
        expect(menu().map((one) => one.label)).toEqual([
            "Move 2 items...",
            "Clear selection",
            "Delete 2 items",
        ]);
        menu()[0].pick!(menu()[0]);
        const asked = get(MoveRequests.shared.open)!;
        expect(asked.entries.map((entry) => entry.path)).toEqual(["Beds/Rose.md", "Xylem.md"]);
        MoveRequests.shared.close(asked);

        world.services.overlays.store.dismiss();
        await fireEvent.contextMenu(row("Yarrow"));
        expect(menu().map((one) => one.label)).toContain("Select");
        expect(menu().map((one) => one.label)).toContain("Delete");
    });

    it("all move when one of them is dragged", async () => {
        await show();
        await click("Rose", { ctrlKey: true });
        await click("Xylem", { ctrlKey: true });
        const drag = async (name: string) => {
            const data = {
                types: [TreeDrag.TYPE],
                setData: () => {},
                getData: () => "",
                setDragImage: () => {},
            };
            await fireEvent.dragStart(row(name), { dataTransfer: data });
            await fireEvent.dragOver(row("Drafts"), { dataTransfer: data });
            const said = screen.queryByTestId("drag-label")?.textContent;
            await fireEvent.drop(row("Drafts"), { dataTransfer: data });
            return said;
        };

        expect(await drag("Xylem")).toMatch(/2 items/);
        await waitFor(async () =>
            expect(await paths()).toEqual(["Beds/Tulip.md", "Drafts/old.md", "Yarrow.md"]),
        );
        const all = (await world.api.listTree(REPO)).map((entry) => entry.path);
        expect(all).toEqual(expect.arrayContaining(["Drafts/Rose.md", "Drafts/Xylem.md"]));
    });

    it("grow by a tap on a phone, where the arrow still opens a folder", async () => {
        await show(true);
        const open = vi.spyOn(world.services.tabs, "open");
        await fireEvent.contextMenu(row("Xylem"));
        const select = menu().find((one) => one.label === "Select")!;
        select.pick!(select);
        await waitFor(() => expect(picked()).toEqual(["Xylem.md"]));

        await click("Yarrow");
        await click("Drafts");
        expect(picked()).toEqual(["Drafts", "Xylem.md", "Yarrow.md"]);
        await click("Drafts");
        const arrow = row("Beds").querySelector(".arrow");
        if (arrow) {
            await fireEvent.click(arrow, { detail: 1 });
            await waitFor(() =>
                expect(screen.queryByRole("treeitem", { name: "Rose" })).toBeNull(),
            );
        }
        expect(open).not.toHaveBeenCalled();

        await press("Close");
        expect(picked()).toEqual([]);
    });
});
