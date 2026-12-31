import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GlyphPaths } from "../../components/look/parts/GlyphPaths";
import { PhoneShell } from "../../components/phone/PhoneShell";
import AppShell from "../../components/shell/AppShell.svelte";
import DragLabel from "../../components/shell/DragLabel.svelte";
import { FileActions } from "../../js/app/FileActions";
import { Menu } from "../../js/app/overlay/Menu";
import { TreeDrag } from "../../js/app/files/TreeDrag";
import { FakeApi } from "../fake_api";
import { Pointer } from "../overlay/pointer";
import { World } from "../shell/world";
import { FakeLayout } from "./fake_layout";
import NotebooksHarness from "./NotebooksHarness.svelte";

const GARDEN = FakeApi.REPO_ID;

describe("the files page of a phone", () => {
    let world: World;
    let phone: PhoneShell;
    let shed: string;

    beforeEach(async () => {
        await World.clear();
        world = new World(true);
        const other = await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/Shed",
            sync: false,
            make: false,
        });
        shed = other.id;
        for (const name of ["a", "b", "c"]) add(`Projects/Photos/${name}.md`);
        add("Projects/plan.md");
        add("Tools.md");
        phone = new PhoneShell(world.services);
        phone.start();
        phone.narrow = true;
        await world.services.tree.start();
        await world.services.repos.start();
        await world.services.opened.toggle(GARDEN, false);
    });

    afterEach(() => vi.restoreAllMocks());

    const add = (path: string) => world.api.changeOnDisk(shed, path, "text");
    const show = () =>
        render(NotebooksHarness, { props: { services: world.services, phone, part: "pages" } });
    const place = () => get(phone.state).place;
    const notebook = (name = "Shed") => screen.getByRole("button", { name });
    const row = (name: string) => screen.getByRole("treeitem", { name });
    const noRow = (name: string) => screen.queryByRole("treeitem", { name });
    const entries = () =>
        get(world.services.overlays.store.menu)!.entries.filter((entry) => Menu.isItem(entry));
    const labels = () => entries().map((entry) => entry.label);
    const scroller = () => document.querySelector<HTMLElement>("[data-scroller]")!;
    const path = () => within(screen.getByRole("navigation", { name: "Path" }));
    const scroll = async (y: number) => {
        scroller().scrollTop = y;
        await fireEvent.scroll(scroller());
        await tick();
    };

    const open = async (...folders: string[]) => {
        await world.services.opened.toggle(shed, true);
        await world.services.tree.load(shed);
        for (const folder of folders) world.services.tree.toggle(shed, folder, true);
    };

    it("opens a notebook and a folder in place", async () => {
        show();
        expect(notebook()).toHaveAttribute("aria-expanded", "false");

        await fireEvent.click(notebook());
        await fireEvent.click(await screen.findByRole("treeitem", { name: "Projects" }));

        expect(row("plan")).toBeInTheDocument();
        expect(notebook()).toHaveAttribute("aria-expanded", "true");
        expect(get(world.services.repos.current)).toBe(shed);
        expect(place()).toEqual({ view: "files" });

        await fireEvent.click(notebook());
        expect(noRow("plan")).toBeNull();
    });

    it("says under a name only what needs the person", async () => {
        show();
        const block = () => notebook().closest("[data-block]")!;
        // Shed has no address, so its line says so.
        const local = /^Shed\s*Only on this device\s*Set up sync$/;
        expect(block()).toHaveTextContent(local);

        await fireEvent.click(screen.getByRole("button", { name: "Hide Shed" }));
        await screen.findByRole("button", { name: "Show Shed" });
        expect(block()).toHaveTextContent(local);

        world.api.setSyncState(shed, { kind: "Failed", message: "no", needs_token: true });
        await waitFor(() => expect(block()).toHaveTextContent(/^Shed\s*token needed$/));
    });

    it("says that the folder of a notebook is gone", async () => {
        const all = await world.api.listRepos();
        vi.spyOn(world.api, "listRepos").mockResolvedValue(
            all.map((one) => (one.id === shed ? { ...one, missing: true } : one)),
        );
        await world.services.repos.load();
        show();

        expect(notebook().closest("[data-block]")).toHaveTextContent(/^Shed\s*Folder not found$/);
    });

    it("leads from the reason under a name to the sync page", async () => {
        world.api.setSyncState(shed, { kind: "Failed", message: "no", needs_token: true });
        show();

        await fireEvent.click(await screen.findByRole("button", { name: "token needed" }));

        await waitFor(() =>
            expect(place()).toEqual({ view: "screen", target: { kind: "sync", repoId: shed } }),
        );
    });

    it("shows the pins, and opens a pinned folder in the list", async () => {
        await world.api.setPin(shed, "Projects/Photos", true);
        await world.api.setPin(shed, "Tools.md", true);
        await world.services.tree.load(shed);
        show();

        const pinned = within(await screen.findByRole("group", { name: "Pinned" }));
        await fireEvent.click(await pinned.findByRole("button", { name: "Photos" }));

        expect(await screen.findByRole("treeitem", { name: "a" })).toBeInTheDocument();
        expect(place()).toEqual({ view: "files" });
    });

    it("hides a folder from its menu, and opens it from the pins", async () => {
        await world.services.looks.start();
        await world.api.setPin(shed, "Projects/Photos", true);
        await open("Projects");
        show();
        await fireEvent.contextMenu(row("Photos"));
        expect(labels()).toContain("Hide from the list");

        await world.services.looks.setHidden(shed, "Projects/Photos", true);
        expect(await screen.findByText("1 folder hidden")).toBeInTheDocument();
        expect(screen.queryByRole("treeitem", { name: "Photos" })).toBeNull();

        const pinned = within(screen.getByRole("group", { name: "Pinned" }));
        await fireEvent.click(pinned.getByRole("button", { name: "Photos" }));
        expect(await screen.findByRole("treeitem", { name: "Photos" })).toHaveClass("veiled");
    });

    it("opens the menu of a row with a long press, and drags no row", async () => {
        await open("Projects");
        show();

        await fireEvent.contextMenu(row("Photos"));
        expect(labels()).toContain("Icon and color");
        expect(labels()).not.toContain("Open in a new tab");
        await fireEvent.contextMenu(row("plan"));
        expect(labels()).toContain("Pin");
        expect(row("plan")).not.toHaveAttribute("draggable", "true");
    });

    it("gives a text file the sign of code, and a plain one that of a list", async () => {
        add("Projects/water.py");
        add("Projects/order.txt");
        add("Projects/run.log");
        await open("Projects");
        show();
        const drawn = (name: string) => row(name).querySelector("svg path")!.getAttribute("d");

        expect(drawn("water.py")).toBe(GlyphPaths.all.angles);
        expect(drawn("order.txt")).toBe(GlyphPaths.all.list);
        expect(drawn("run.log")).toBe(GlyphPaths.all.list);
    });

    it("opens nothing for a pinned file that Folium cannot open", async () => {
        add("box.zip");
        await world.api.setPin(shed, "box.zip", true);
        await world.services.tree.load(shed);
        const outside = vi.spyOn(world.api, "openExternal");
        show();
        const pinned = within(await screen.findByRole("group", { name: "Pinned" }));
        const file = await pinned.findByRole("button", { name: "box.zip" });

        await fireEvent.click(file);

        expect(file).toHaveClass("quiet");
        expect(outside).not.toHaveBeenCalled();
        expect(place()).toEqual({ view: "files" });
    });

    const touch = async (name: string, type: string, y: number) => {
        row(name).dispatchEvent(Pointer.event(type, 40, y));
        await tick();
    };
    const lift = async (name: string) => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        await touch(name, "pointerdown", 200);
        vi.advanceTimersByTime(500);
        vi.useRealTimers();
        await tick();
    };

    it("cancels a drag with the back button", async () => {
        await open("Projects");
        show();
        document.elementFromPoint = () => row("Photos");
        await lift("plan");
        await touch("plan", "pointermove", 260);
        expect(row("plan")).toHaveClass("moving");

        expect(await phone.back()).toBe(true);
        await tick();
        expect(row("plan")).not.toHaveClass("moving");
        await touch("plan", "pointerup", 260);
        TreeDrag.shared.end();

        const paths = (await world.api.listTree(shed)).map((entry) => entry.path);
        expect(paths).toContain("Projects/plan.md");
    });

    const notebookRow = () => notebook().parentElement!;

    it("takes a drag of a finger on the row of its notebook, to the top", async () => {
        await open("Projects");
        render(DragLabel);
        show();
        document.elementFromPoint = () => notebook();
        await lift("plan");
        await touch("plan", "pointermove", 260);

        expect(notebookRow()).toHaveClass("takes");
        expect(screen.getByTestId("drag-label")).toHaveTextContent("to the top of the notebook");

        await touch("plan", "pointerup", 260);
        await waitFor(async () => {
            const paths = (await world.api.listTree(shed)).map((entry) => entry.path);
            expect(paths).toContain("plan.md");
        });
    });

    it("takes a drag of the mouse on the row of its notebook, to the top", async () => {
        await open("Projects");
        show();
        const dataTransfer = {
            types: [TreeDrag.TYPE],
            setData: () => {},
            getData: () => "",
            files: [],
            items: [],
        };
        await fireEvent.dragStart(row("plan"), { dataTransfer });

        expect(await fireEvent.dragOver(notebook(), { dataTransfer })).toBe(false);
        expect(notebookRow()).toHaveClass("takes");
        await fireEvent.drop(notebook(), { dataTransfer });

        await waitFor(async () => {
            const paths = (await world.api.listTree(shed)).map((entry) => entry.path);
            expect(paths).toContain("plan.md");
        });
        expect(notebookRow()).not.toHaveClass("takes");
    });

    it("has the title and no path at the top of the list", async () => {
        FakeLayout.install();
        await open("Projects", "Projects/Photos");
        show();

        await scroll(0);

        expect(screen.getByRole("heading", { name: "Notebooks" })).toBeInTheDocument();
        expect(screen.queryByRole("navigation", { name: "Path" })).toBeNull();
    });

    // The closed notebook and the title are 112px, the row of Shed is 56 and a row is 29.
    const inPhotos = async () => {
        FakeLayout.install();
        await open("Projects", "Projects/Photos");
        show();
        await scroll(140);
    };

    it("shows the folders above and the folder in view", async () => {
        await inPhotos();

        expect(path().getByRole("button", { name: "Shed" })).toBeInTheDocument();
        expect(path().getByRole("button", { name: "Projects" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Close Photos" })).toHaveTextContent("Photos");
    });

    it("closes the folder of the line, and keeps its row in view", async () => {
        await inPhotos();

        await fireEvent.click(screen.getByRole("button", { name: "Close Photos" }));

        await waitFor(() => expect(noRow("a")).toBeNull());
        // The row of Photos is the second of the tree, just below the lines.
        await waitFor(() => expect(scroller().scrollTop).toBe(168 + 29 - 110));
        expect(row("Photos")).toHaveAttribute("data-lit");
    });

    it("brings a folder of the path up and leaves it open", async () => {
        await inPhotos();

        await fireEvent.click(path().getByRole("button", { name: "Projects" }));

        await waitFor(() => expect(scroller().scrollTop).toBe(168 - 110));
        expect(row("Projects")).toHaveAttribute("aria-expanded", "true");
        expect(row("a")).toBeInTheDocument();
    });

    it("shows only the line of the notebook at the top of its files, and closes it", async () => {
        FakeLayout.install();
        await open();
        show();

        await scroll(130);

        expect(path().queryAllByRole("button")).toEqual([]);
        await fireEvent.click(screen.getByRole("button", { name: "Close Shed" }));
        expect(notebook()).toHaveAttribute("aria-expanded", "false");
    });

    it("brings a notebook of the path to the top, with its line and its first row below", async () => {
        await inPhotos();

        await fireEvent.click(path().getByRole("button", { name: "Shed" }));
        await fireEvent.scroll(scroller());
        await tick();

        // The row of Shed starts after 112px and is 56px high, so its files start after 168px.
        expect(scroller().scrollTop).toBe(168 - 110);
        expect(screen.getByRole("button", { name: "Close Shed" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Search" })).toBeInTheDocument();
    });

    it("opens the menu of the folder line with a long press", async () => {
        await inPhotos();

        await fireEvent.contextMenu(screen.getByRole("button", { name: "Close Photos" }));

        expect(labels()).toContain("Rename");
    });

    it("takes a folder that is gone out of the path", async () => {
        await inPhotos();

        for (const name of ["a", "b", "c"]) {
            await world.api.deleteEntry(shed, `Projects/Photos/${name}.md`);
        }

        await waitFor(() =>
            expect(screen.queryByRole("button", { name: "Close Photos" })).toBeNull(),
        );
    });

    const many = () => {
        for (let at = 1; at <= 214; at++) {
            add(`Projects/Many/photo ${String(at).padStart(3, "0")}.md`);
        }
    };

    it("counts the file at the top among those of a folder that shows all", async () => {
        many();
        FakeLayout.install();
        await open("Projects", "Projects/Many");
        show();

        await fireEvent.click(row("Show 208 more"));
        // The first row below the lines is the tenth file of the folder.
        await scroll(168 - 110 + 11 * 29);

        expect(screen.getByRole("button", { name: "Close Many" })).toHaveTextContent("10 of 214");
    });

    // What the menu of an artifact does, and what the window does with the mark.
    const containing = async (file: string) => {
        await new FileActions(world.services).openFolder(shed, file);
        phone.showFile(shed, file);
    };

    it("shows the file of a folder that was asked for, and goes back", async () => {
        many();
        FakeLayout.install();
        await phone.show("library");
        const from = place();
        await containing("Projects/Many/photo 100.md");
        show();

        const file = await screen.findByRole("treeitem", { name: "photo 100" });
        expect(file).toHaveAttribute("aria-selected", "true");
        await waitFor(() => expect(scroller().scrollTop).toBeGreaterThan(99 * 29));
        expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
        const above = within(screen.getByRole("navigation", { name: "Folders of the file" }));
        for (const name of ["Shed", "Projects", "Many"]) {
            expect(above.getByRole("button", { name })).toBeInTheDocument();
        }
        await phone.settled();
        expect(get(world.services.tree.marked)).not.toBeNull();

        await fireEvent.click(screen.getByRole("button", { name: "Back" }));

        await waitFor(() => expect(place()).toEqual(from));
    });

    it("gives the list without the arrow for Files in the bar", async () => {
        await containing("Projects/plan.md");
        show();
        await screen.findByRole("button", { name: "Back" });

        phone.files();

        await waitFor(() => expect(screen.queryByRole("button", { name: "Back" })).toBeNull());
        expect(await screen.findByRole("treeitem", { name: "plan" })).toBeInTheDocument();
    });

    it("opens a hidden notebook to show its file, and leaves it hidden", async () => {
        await world.services.shown.toggle(shed);
        await containing("Projects/plan.md");
        show();

        expect(await screen.findByRole("treeitem", { name: "plan" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Show Shed" })).toBeInTheDocument();
    });

    it("keeps the rows in place while a note lies over them", async () => {
        await open("Projects");
        show();
        const list = scroller();
        list.scrollTop = 120;

        await fireEvent.click(row("plan"));
        await waitFor(() => expect(place()).toMatchObject({ view: "screen" }));
        await phone.back();
        await phone.settled();

        expect(place()).toEqual({ view: "files" });
        expect(scroller()).toBe(list);
        expect(list.scrollTop).toBe(120);
    });

    // How far below the top of the list a row of a notebook is.
    const gap = (name: string, repoId = shed) => {
        const tree = document.querySelector(`[role="tree"][data-repo="${repoId}"]`)!;
        const slot = within(tree as HTMLElement).getByRole("treeitem", { name }).parentElement!;
        return tree.getBoundingClientRect().top + parseFloat(slot.style.top);
    };

    // Waits until the list has followed a change of the files.
    const settled = () => new Promise((done) => setTimeout(done, 30));

    it("keeps the row in view when a file arrives above it", async () => {
        await inPhotos();
        const before = gap("b");

        add("Projects/Photos/0.md");
        await screen.findByRole("treeitem", { name: "0" });
        await settled();

        expect(gap("b")).toBe(before);
        expect(scroller().scrollTop).toBe(140 + 29);
    });

    it("takes the next row when the first one in view is gone", async () => {
        await inPhotos();
        const before = gap("b");

        await world.api.deleteEntry(shed, "Projects/Photos/a.md");
        await waitFor(() => expect(noRow("a")).toBeNull());
        await settled();

        expect(gap("b")).toBe(before);
    });

    it("keeps the row in view when a notebook higher up gets a file", async () => {
        FakeLayout.install();
        await world.services.opened.toggle(GARDEN, true);
        await world.services.tree.load(GARDEN);
        await open("Projects", "Projects/Photos");
        show();
        const rows = world.services.tree.trees;
        await scroll(400);
        const before = gap("b");

        world.api.changeOnDisk(GARDEN, "0 first.md", "text");
        await waitFor(() => expect(get(rows)[GARDEN].paths.has("0 first.md")).toBe(true));
        await settled();

        expect(gap("b")).toBe(before);
        expect(scroller().scrollTop).toBe(400 + 29);
    });

    it("keeps the row in view when a notebook higher up is read for the first time", async () => {
        FakeLayout.install();
        const read = world.api.listTree.bind(world.api);
        let release = () => {};
        const held = new Promise<void>((done) => (release = done));
        vi.spyOn(world.api, "listTree").mockImplementation(async (id) => {
            if (id === GARDEN) await held;
            return read(id);
        });
        await world.services.opened.toggle(GARDEN, true);
        await open("Projects", "Projects/Photos");
        show();
        await scroll(140);
        const before = gap("b");

        release();
        await waitFor(() => expect(screen.getAllByRole("tree")).toHaveLength(2));
        await settled();

        expect(gap("b")).toBe(before);
        expect(scroller().scrollTop).toBeGreaterThan(140);
    });

    it("stays at the top of the list when a file arrives", async () => {
        FakeLayout.install();
        await open("Projects", "Projects/Photos");
        show();

        add("Projects/Photos/0.md");
        await screen.findByRole("treeitem", { name: "0" });
        await settled();

        expect(scroller().scrollTop).toBe(0);
    });

    it("renames the folder of the line, which shows all as before and stays in view", async () => {
        many();
        FakeLayout.install();
        await open("Projects", "Projects/Many");
        show();
        await fireEvent.click(row("Show 208 more"));
        await scroll(168 - 110 + 11 * 29);
        const before = gap("photo 010");

        await fireEvent.contextMenu(screen.getByRole("button", { name: "Close Many" }));
        const rename = entries().find((entry) => entry.label === "Rename") as unknown as {
            pick: (item: unknown) => void;
        };
        rename.pick(rename);
        await waitFor(() => expect(get(world.services.overlays.store.question)).not.toBeNull());
        get(world.services.overlays.store.question)!.answer(true, "Zoo");

        const line = await screen.findByRole("button", { name: "Close Zoo" });
        await settled();
        expect(line).toHaveTextContent("10 of 214");
        expect(path().getByRole("button", { name: "Projects" })).toBeInTheDocument();
        expect(gap("photo 010")).toBe(before);
        expect(screen.queryByRole("treeitem", { name: /^Show \d+ more$/ })).toBeNull();
    });

    // jsdom gives the list no height, so the test says how long it is.
    const tall = () => {
        Object.defineProperty(scroller(), "scrollHeight", { value: 10000, configurable: true });
    };

    it("leaves the scroll position alone when a change moves no row in view", async () => {
        await inPhotos();
        const writes: number[] = [];
        let at = scroller().scrollTop;
        Object.defineProperty(scroller(), "scrollTop", {
            configurable: true,
            get: () => at,
            set: (next: number) => {
                writes.push(next);
                at = next;
            },
        });

        add("Zebra.md");
        await screen.findByRole("treeitem", { name: "Zebra" });
        await settled();

        expect(writes).toEqual([]);
    });

    it("adds to the scroll that a fling made while the files were read", async () => {
        await inPhotos();
        tall();
        let flung = false;
        const stop = world.services.tree.trees.subscribe((trees) => {
            if (flung || !trees[shed]?.paths.has("Projects/Photos/0.md")) return;
            flung = true;
            scroller().scrollTop = 150;
        });

        add("Projects/Photos/0.md");
        await screen.findByRole("treeitem", { name: "0" });
        await settled();
        stop();

        expect(scroller().scrollTop).toBe(150 + 29);
    });

    it("does not move the rows for a rename that failed", async () => {
        for (const name of ["a", "b", "c"]) add(`Projects/Old/${name}.md`);
        FakeLayout.install();
        await open("Projects", "Projects/Old", "Projects/Photos");
        show();
        // The rows of Photos follow Projects, Old, its three files and Photos.
        await scroll(168 - 110 + 6 * 29);
        vi.spyOn(world.api, "renameEntry").mockRejectedValue("the name is taken");
        await expect(
            world.services.tree.relocate(shed, "Projects/Photos", "Projects/Old", []),
        ).rejects.toBeTruthy();
        await settled();
        const place = () =>
            parseFloat(
                document.querySelector<HTMLElement>(`[data-path="Projects/Photos/b.md"]`)!
                    .parentElement!.style.top,
            ) - scroller().scrollTop;
        const before = place();

        add("Projects/Photos/0.md");
        await screen.findByRole("treeitem", { name: "0" });
        await settled();

        expect(place()).toBe(before);
        expect(scroller().scrollTop).toBe(168 - 110 + 7 * 29);
    });

    it("brings a file that was just added out from under the lines", async () => {
        await inPhotos();

        world.services.tree.brought.set({ repoId: shed, path: "Projects/Photos/a.md" });

        // The row of a is the third of the tree.
        await waitFor(() => expect(scroller().scrollTop).toBe(168 + 2 * 29 - 110));
    });

    it("says that it cannot read a notebook, and drops a file that was asked for", async () => {
        const read = world.api.listTree.bind(world.api);
        let broken = true;
        vi.spyOn(world.api, "listTree").mockImplementation(async (id) => {
            if (id === shed && broken) throw new Error("no");
            return read(id);
        });
        FakeLayout.install();
        many();
        await world.services.opened.toggle(shed, true);
        phone.showFile(shed, "Projects/Many/photo 100.md");
        show();
        expect(await screen.findByText("Folium cannot read this folder.")).toBeInTheDocument();

        broken = false;
        await fireEvent.click(screen.getByRole("button", { name: "Try again" }));
        world.services.tree.toggle(shed, "Projects", true);
        world.services.tree.toggle(shed, "Projects/Many", true);
        await screen.findByRole("treeitem", { name: "photo 001" });
        await settled();

        expect(scroller().scrollTop).toBe(0);
    });

    it("says that a notebook with no file is ready", async () => {
        const read = world.api.listTree.bind(world.api);
        vi.spyOn(world.api, "listTree").mockImplementation(async (id) =>
            id === shed ? [] : read(id),
        );
        await world.services.opened.toggle(shed, true);
        show();

        expect(await screen.findByText("Your notebook is ready")).toBeInTheDocument();
    });

    it("keeps the scroll handle clear of the upper edge, also at the start of the list", async () => {
        FakeLayout.install();
        await open("Projects");
        show();
        tall();
        Object.defineProperty(scroller(), "clientHeight", { value: 600, configurable: true });

        await scroll(0);

        const handle = screen.getByRole("scrollbar");
        expect(handle.parentElement).toHaveStyle({ top: "110px" });
        expect(scroller().contains(handle)).toBe(false);
    });

    it("gives a note its icon, as the other files have", async () => {
        await open("Projects");
        show();

        expect(row("plan").querySelector("svg")).not.toBeNull();
    });
});

describe("the bottom bar of a phone during a drag", () => {
    let world: World;

    beforeEach(async () => {
        await World.clear();
        // The window is as wide as a phone.
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get: () => 390,
        });
        world = new World(true);
        world.api.changeOnDisk(GARDEN, "Water plan.md", "");
    });

    afterEach(() => {
        delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
        TreeDrag.shared.end();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("the_bar_takes_a_drop", async () => {
        render(AppShell, { props: { services: world.services } });
        const row = await screen.findByRole("treeitem", { name: "Water plan" });
        const dock = () => screen.queryByRole("navigation", { name: "Folium" });
        const bar = () => screen.queryByText("Drop here to find a folder");
        expect(dock()).toBeInTheDocument();
        const touch = async (type: string, y: number) => {
            row.dispatchEvent(Pointer.event(type, 40, y));
            await tick();
        };

        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        await touch("pointerdown", 200);
        vi.advanceTimersByTime(500);
        vi.useRealTimers();
        document.elementFromPoint = () => null;
        await touch("pointermove", 400);
        expect(bar()).toBeInTheDocument();
        expect(dock()).not.toBeInTheDocument();

        document.elementFromPoint = () => bar();
        await touch("pointermove", 700);
        await touch("pointerup", 700);

        expect(await screen.findByRole("dialog", { name: "Move to..." })).toBeInTheDocument();
        expect(screen.getByText("Move Water plan")).toBeInTheDocument();
        expect(bar()).not.toBeInTheDocument();
        expect(dock()).toBeInTheDocument();
    });
});
