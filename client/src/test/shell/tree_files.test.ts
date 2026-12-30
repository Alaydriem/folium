import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FileTree from "../../components/shell/FileTree.svelte";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import { Menu } from "../../js/app/overlay/Menu";
import { DropGuard } from "../../js/app/files/DropGuard";
import { DroppedFiles } from "../../js/app/files/DroppedFiles";
import { TreeDrag } from "../../js/app/files/TreeDrag";
import { FakeDrop } from "../app/files/fake_drop";
import { FakeApi } from "../fake_api";
import { FakeNotes } from "../fake_notes";
import LibraryHarness from "../library/LibraryHarness.svelte";
import { mockInvoke } from "../tauri";
import { World } from "./world";

const REPO = FakeApi.REPO_ID;

describe("files for the file tree", () => {
    let world: World;

    const row = (name: string) => screen.getByRole("treeitem", { name });
    const list = () => screen.getByRole("tree", { name: /^Files/ });
    const show = async () => {
        await world.services.tree.start();
        await world.services.repos.start();
        await world.services.tree.load(REPO);
        return render(FileTree, { props: { services: world.services, repoId: REPO } });
    };
    const paths = async () => (await world.api.listTree(REPO)).map((entry) => entry.path);
    const leaf = () => new FakeDrop(FakeDrop.file("leaf.png")).data;

    beforeEach(async () => {
        await World.clear();
        world = new World();
        world.api.changeOnDisk(REPO, "Alpha/one.md", "");
        world.api.changeOnDisk(REPO, "Zulu.md", "");
    });

    afterEach(() => {
        TreeDrag.shared.end();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    describe("that Folium cannot open", () => {
        const own = ["Alpha", "box.zip", "core.dat", "one", "Zulu"];
        const names = () =>
            screen
                .getAllByRole("treeitem")
                .map((one) => one.getAttribute("aria-label")!)
                .filter((name) => own.includes(name));
        const shownRow = (words: string) => screen.getByText(words);
        const button = (name: "Show" | "Hide") =>
            screen.getByRole("button", { name: new RegExp(`^${name} \\d`) });

        beforeEach(() => {
            world.api.changeOnDisk(REPO, "Alpha/box.zip", "");
            world.api.changeOnDisk(REPO, "Alpha/core.dat", "");
            world.services.tree.toggle(REPO, "Alpha", true);
        });

        it("are left out, and one row says how many and shows them", async () => {
            await show();
            expect(names()).toEqual(["Alpha", "one", "Zulu"]);
            expect(shownRow("2 files not shown")).toBeInTheDocument();

            await fireEvent.click(button("Show"));

            expect(names()).toEqual(["Alpha", "box.zip", "core.dat", "one", "Zulu"]);
            expect(shownRow("2 other files")).toBeInTheDocument();
            expect(row("box.zip")).toHaveClass("quiet");
            expect(row("one")).not.toHaveClass("quiet");

            await fireEvent.click(button("Hide"));
            expect(names()).toEqual(["Alpha", "one", "Zulu"]);
        });

        it("are counted as one file, and a folder with none has no row", async () => {
            world.api.changeOnDisk(REPO, "Beta/last.bin", "");
            world.services.tree.toggle(REPO, "Beta", true);
            await show();

            expect(shownRow("1 file not shown")).toBeInTheDocument();
            expect(screen.getAllByRole("button", { name: /^Show \d/ })).toHaveLength(2);
        });

        it("stay shown in their folder on this device", async () => {
            const view = await show();
            await fireEvent.click(button("Show"));
            await world.services.tree.saved();
            view.unmount();

            world = new World();
            world.api.changeOnDisk(REPO, "Alpha/box.zip", "");
            await show();

            expect(await screen.findByRole("treeitem", { name: "box.zip" })).toBeInTheDocument();
        });

        it("name their number on the button, which keeps its short words", async () => {
            world.api.changeOnDisk(REPO, "Beta/last.bin", "");
            world.services.tree.toggle(REPO, "Beta", true);
            await show();

            const two = screen.getByRole("button", { name: "Show 2 files" });
            expect(two).toHaveTextContent(/^Show$/);
            await fireEvent.click(screen.getByRole("button", { name: "Show 1 file" }));
            expect(screen.getByRole("button", { name: "Hide 1 file" })).toHaveTextContent(/^Hide$/);
        });

        it("open nothing", async () => {
            const outside = vi.spyOn(world.api, "openExternal");
            const open = vi.spyOn(world.services.tabs, "open");
            await show();
            await fireEvent.click(button("Show"));

            await fireEvent.click(row("box.zip"));

            expect(outside).not.toHaveBeenCalled();
            expect(open).not.toHaveBeenCalled();
        });

        it("have a row that the arrow keys pass and that no drag takes", async () => {
            await show();
            const words = shownRow("2 files not shown").closest("[data-path]")!;
            expect(words).not.toHaveAttribute("role", "treeitem");
            expect(words).not.toHaveAttribute("draggable", "true");
            row("one").focus();

            await fireEvent.keyDown(row("one"), { key: "ArrowDown" });

            await waitFor(() => expect(row("Garden")).toHaveFocus());
            await fireEvent.keyDown(row("Garden"), { key: "ArrowUp" });
            await waitFor(() => expect(row("one")).toHaveFocus());
            expect(button("Show")).not.toHaveAttribute("tabindex", "-1");
        });

        it("show in their folder once the person adds one there", async () => {
            await show();
            const added = new FakeDrop(FakeDrop.file("seed.bin")).data;

            await fireEvent.drop(row("Alpha"), { dataTransfer: added });

            await waitFor(() => expect(row("seed.bin")).toHaveFocus());
            expect(shownRow("3 other files")).toBeInTheDocument();
        });

        it("take a dropped file into their folder through their row", async () => {
            await show();

            await fireEvent.drop(shownRow("2 files not shown"), { dataTransfer: leaf() });

            await waitFor(async () => expect(await paths()).toContain("Alpha/leaf.png"));
            expect(await paths()).not.toContain("leaf.png");
        });
    });

    it("shows a text file with its ending, and with no icon", async () => {
        world.api.changeOnDisk(REPO, "water.py", "");
        await show();

        expect(row("water.py").querySelector("svg")).toBeNull();
    });

    it("counts the text files of a folder with its notes, and no other files", async () => {
        world.api.changeOnDisk(REPO, "Alpha/beds.json", "{}");
        world.api.changeOnDisk(REPO, "Alpha/page.html", "");
        world.api.changeOnDisk(REPO, "Alpha/box.zip", "");
        await show();

        expect(row("Alpha")).toHaveTextContent("3");
    });

    it("adds a file to the folder that it is dropped on, and shows the new row", async () => {
        await show();
        expect(row("Alpha")).toHaveAttribute("aria-expanded", "false");

        await fireEvent.drop(row("Alpha"), { dataTransfer: leaf() });

        await waitFor(() => expect(row("leaf.png")).toHaveFocus());
        expect(row("Alpha")).toHaveAttribute("aria-expanded", "true");
        expect(await paths()).toContain("Alpha/leaf.png");
    });

    it("adds a file to the folder of the file that it is dropped on", async () => {
        world.services.tree.toggle(REPO, "Alpha", true);
        await show();

        await fireEvent.drop(row("one"), { dataTransfer: leaf() });

        await waitFor(async () => expect(await paths()).toContain("Alpha/leaf.png"));
        expect(await paths()).not.toContain("leaf.png");
    });

    it("adds a file at the top when it is dropped below the rows", async () => {
        await show();

        await fireEvent.drop(list(), { dataTransfer: leaf() });

        await waitFor(async () => expect(await paths()).toContain("leaf.png"));
    });

    it("brings a dropped folder in as one row", async () => {
        await show();
        const site = FakeDrop.folder("Site", [FakeDrop.file("index.html")]);

        await fireEvent.drop(row("Alpha"), { dataTransfer: new FakeDrop(site).data });

        await waitFor(() => expect(row("Site")).toHaveFocus());
        expect(await paths()).toContain("Alpha/Site/index.html");
    });

    it("leaves the focus with the person who types somewhere else", async () => {
        await show();
        const field = document.body.appendChild(document.createElement("input"));
        field.focus();

        await fireEvent.drop(row("Alpha"), { dataTransfer: leaf() });

        await waitFor(() => expect(row("leaf.png")).toBeInTheDocument());
        expect(field).toHaveFocus();
        field.remove();
    });

    it("lights up a folder for a file, and nothing for text", async () => {
        await show();
        const text = { types: ["text/plain"], getData: () => "words" };

        await fireEvent.dragOver(row("Alpha"), { dataTransfer: text });
        expect(row("Alpha")).not.toHaveAttribute("data-drop-target");
        expect(list()).not.toHaveAttribute("data-drop-target");

        await fireEvent.dragOver(row("Alpha"), { dataTransfer: leaf() });
        expect(row("Alpha")).toHaveAttribute("data-drop-target");
        await fireEvent.dragLeave(row("Alpha"));
        expect(row("Alpha")).not.toHaveAttribute("data-drop-target");
    });

    it("goes dark when the drag ends and no event tells the list", async () => {
        await show();
        const detach = DropGuard.attach(window);
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const { data } = new FakeDrop(FakeDrop.file("leaf.png"));
        row("Alpha").dispatchEvent(
            Object.assign(new Event("dragover", { bubbles: true, cancelable: true }), {
                dataTransfer: data,
            }),
        );
        await tick();
        expect(row("Alpha")).toHaveAttribute("data-drop-target");

        vi.advanceTimersByTime(1000);
        await tick();

        expect(row("Alpha")).not.toHaveAttribute("data-drop-target");
        detach();
    });

    it("moves a dragged row and makes no copy, and lights up no place where it is already", async () => {
        const add = vi.spyOn(world.api, "addFile");
        await show();
        const dataTransfer = { types: [TreeDrag.TYPE], setData: () => {}, getData: () => "" };
        await fireEvent.dragStart(row("Zulu"), { dataTransfer });

        await fireEvent.dragOver(list(), { dataTransfer });
        expect(list()).not.toHaveAttribute("data-drop-target");
        await fireEvent.dragOver(row("Alpha"), { dataTransfer });
        expect(row("Alpha")).toHaveAttribute("data-drop-target");
        await fireEvent.drop(row("Alpha"), { dataTransfer });

        await waitFor(async () => expect(await paths()).toContain("Alpha/Zulu.md"));
        expect(await paths()).not.toContain("Zulu.md");
        expect(add).not.toHaveBeenCalled();
    });

    it("pastes a file into the folder that has the focus", async () => {
        await show();
        row("Alpha").focus();

        await fireEvent.paste(row("Alpha"), { clipboardData: leaf() });

        await waitFor(async () => expect(await paths()).toContain("Alpha/leaf.png"));
    });

    it("names a pasted screenshot after its time", async () => {
        await show();
        vi.useFakeTimers({ now: new Date(2026, 0, 15, 9, 0, 0), toFake: ["Date"] });

        await fireEvent.paste(row("Alpha"), {
            clipboardData: new FakeDrop(FakeDrop.file("image.png")).data,
        });

        await waitFor(async () =>
            expect(await paths()).toContain("Alpha/Screenshot 2026-01-15 09.00.00.png"),
        );
    });

    const ways = [
        {
            way: "drop",
            send: (at: HTMLElement) => fireEvent.drop(at, { dataTransfer: leaf() }),
        },
        {
            way: "paste",
            send: (at: HTMLElement) => fireEvent.paste(at, { clipboardData: leaf() }),
        },
    ];
    for (const { way, send } of ways) {
        it(`keeps the repo of a ${way} when another repo is opened during the read`, async () => {
            const other = await world.api.addRepo({
                kind: "Open",
                root: "C:/samples/work",
                sync: false,
                make: false,
            });
            await world.services.repos.start();
            await world.services.repos.select(REPO);
            render(AppShell, { props: { services: world.services } });
            await screen.findByRole("treeitem", { name: "Alpha" });
            const read = DroppedFiles.read.bind(DroppedFiles);
            let release!: () => void;
            const held = new Promise<void>((done) => (release = done));
            vi.spyOn(DroppedFiles, "read").mockImplementation(async (data) => {
                const files = await read(data);
                await held;
                return files;
            });

            await send(row("Alpha"));
            await world.services.opened.toggle(REPO, false);
            await world.services.opened.toggle(other.id, true);
            expect(await screen.findByText("This notebook has no files yet.")).toBeInTheDocument();
            release();

            await waitFor(async () => expect(await paths()).toContain("Alpha/leaf.png"));
            expect(await world.api.listTree(other.id)).toEqual([]);
        });
    }

    it("takes a drop in a repo with no files", async () => {
        for (const path of await paths()) {
            if (/\.\w+$/.test(path)) await world.api.deleteEntry(REPO, path);
        }
        // The list does not show this one, but its folder.
        await world.api.deleteEntry(REPO, FakeNotes.IMAGE_PATH);
        expect(await paths()).toEqual([]);
        render(AppShell, { props: { services: world.services } });
        expect(await screen.findByText("This notebook has no files yet.")).toBeInTheDocument();

        await fireEvent.drop(list(), { dataTransfer: leaf() });

        await waitFor(() => expect(row("leaf.png")).toBeInTheDocument());
    });
});

describe("the code of a page, and links to code", () => {
    let world: World;

    const PAGE = "Water plan.html";
    const HTML = "<h1>Water</h1>\n";
    const target = () => TabState.target(world.services.tabs.activeTab());
    const lines = () =>
        get(world.services.overlays.store.menu)!
            .entries.filter(Menu.isItem)
            .map((one) => one.label);
    const pick = (label: string) => {
        const entries = get(world.services.overlays.store.menu)!.entries.filter(Menu.isItem);
        const found = entries.find((one) => one.label === label)!;
        found.pick!(found);
    };
    const editor = () =>
        EditorView.findFromDOM(document.querySelector<HTMLElement>(".cm-content")!)!;

    async function start(mobile = false) {
        await World.clear();
        world = new World(mobile);
        mockInvoke({
            artifact_access: () => ({ url: "about:blank", external: false, restart: false }),
            artifact_storage_all: () => ({}),
        });
        world.api.changeOnDisk(REPO, PAGE, HTML);
        world.api.changeOnDisk(REPO, "water.py", "DRY_DAYS = 3\n");
        world.api.changeOnDisk(REPO, "leaf.png", "");
        world.api.changeOnDisk(REPO, "Beds.md", "[[water.py]]\n\n[script](water.py)\n\nend");
    }

    async function list() {
        await world.services.tree.start();
        await world.services.repos.start();
        await world.services.tree.load(REPO);
        render(FileTree, { props: { services: world.services, repoId: REPO } });
    }

    async function shell() {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    }

    afterEach(() => {
        Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
    });

    const row = (name: RegExp) => screen.getByRole("treeitem", { name });

    it("is one line of the menu in the list, below Open, and opens the code tab", async () => {
        await start();
        await list();

        await fireEvent.contextMenu(row(/^Water plan/));
        await waitFor(() => expect(get(world.services.overlays.store.menu)).toBeTruthy());
        expect(lines().indexOf("Edit code")).toBe(lines().indexOf("Open") + 1);
        pick("Edit code");

        await waitFor(() => expect(target()).toMatchObject({ kind: "code", path: PAGE }));
    });

    it("leaves a press on the page opening the page", async () => {
        await start();
        await list();

        await fireEvent.click(row(/^Water plan/));

        await waitFor(() => expect(target()).toMatchObject({ kind: "artifact", path: PAGE }));
    });

    it.each([/^Beds/, /^leaf/])("is not in the menu of %s", async (name) => {
        await start();
        await list();

        await fireEvent.contextMenu(row(name));

        await waitFor(() => expect(get(world.services.overlays.store.menu)).toBeTruthy());
        expect(lines()).not.toContain("Edit code");
    });

    it("is in the menu of the page's card in Artifacts, below Open", async () => {
        await start();
        render(LibraryHarness, { services: world.services });

        await fireEvent.contextMenu(await screen.findByRole("button", { name: "Water plan" }));

        await waitFor(() => expect(get(world.services.overlays.store.menu)).toBeTruthy());
        expect(lines().indexOf("Edit code")).toBe(lines().indexOf("Open") + 1);
        pick("Edit code");
        await waitFor(() => expect(target()).toMatchObject({ kind: "code", path: PAGE }));
    });

    it("loads the open page again after its code is saved in another tab", async () => {
        await start();
        await shell();
        await world.services.tabs.open({ kind: "artifact", repoId: REPO, path: PAGE });
        const first = await screen.findByTitle(PAGE);
        const page = world.services.tabs.activeTab()!.id;
        await world.services.tabs.open(
            { kind: "code", repoId: REPO, path: PAGE },
            { newTab: true },
        );
        await waitFor(() => expect(editor()).toBeTruthy());
        editor().dispatch({ changes: { from: 0, insert: "<p>Mint</p>\n" }, userEvent: "input" });

        await waitFor(
            async () => expect((await world.api.openDocument(REPO, PAGE)).text).toContain("Mint"),
            { timeout: 4000 },
        );
        await world.services.tabs.select(page);

        await waitFor(() => expect(screen.getByTitle(PAGE)).not.toBe(first));
    });

    for (const [device, mobile] of [
        ["the PC", false],
        ["a phone", true],
    ] as const) {
        it.each([
            ["[[water.py]]", 0],
            ["[script](water.py)", 1],
        ])(`opens the code tab for a click on %s on ${device}`, async (_, at) => {
            if (mobile) {
                Object.defineProperty(HTMLElement.prototype, "clientWidth", {
                    configurable: true,
                    get: () => 390,
                });
            }
            await start(mobile);
            await shell();
            await world.services.tabs.open({ kind: "note", repoId: REPO, path: "Beds.md" });
            await waitFor(() =>
                expect(document.querySelectorAll(".cm-content .cm-link")).toHaveLength(2),
            );

            await fireEvent.mouseDown(document.querySelectorAll(".cm-content .cm-link")[at]);

            await waitFor(() => expect(target()).toMatchObject({ kind: "code", path: "water.py" }));
        });
    }
});
