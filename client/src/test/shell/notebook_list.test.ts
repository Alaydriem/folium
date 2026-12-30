import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import { AppStore } from "../../js/app/services/AppStore";
import { FileActions } from "../../js/app/FileActions";
import { FakeApi } from "../fake_api";
import { World } from "./world";

const GARDEN = FakeApi.REPO_ID;

describe("the notebooks of the sidebar", () => {
    let world: World;
    let shed: string;

    const side = () => within(screen.getByRole("navigation", { name: "Sidebar" }));
    const block = (name: string) => within(side().getByRole("group", { name }));
    const row = (name: string) => side().getByRole("button", { name });
    const target = () => TabState.target(world.services.tabs.activeTab());
    const saved = async (key: string) => (await AppStore.load()).get<string[]>(key);

    const show = async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await block("Sample notes").findByRole("treeitem", { name: "Plan" });
    };
    const openShed = async () => {
        await fireEvent.click(row("Shed"));
        return block("Shed").findByRole("treeitem", { name: "Plan" });
    };
    const menuOf = async (name: string) => {
        await fireEvent.click(side().getByRole("button", { name: `Menu of ${name}` }));
        return within(screen.getByRole("menu", { name }));
    };

    const plus = async (line: string) => {
        await fireEvent.click(side().getByRole("button", { name: "Add" }));
        const menu = within(screen.getByRole("menu", { name: "Add" }));
        await fireEvent.click(menu.getByRole("menuitem", { name: line }));
    };
    const answer = async (button: string, value: string) => {
        const dialog = within(await screen.findByRole("dialog"));
        await fireEvent.input(dialog.getByRole("textbox"), { target: { value } });
        await fireEvent.click(dialog.getByRole("button", { name: button }));
    };
    const choose = async (name: string, line: string) =>
        fireEvent.click((await menuOf(name)).getByRole("menuitem", { name: line }));
    const paths = async (id: string) => (await world.api.listTree(id)).map((entry) => entry.path);
    const dragged = () => {
        const data = new Map<string, string>();
        return {
            setData: (type: string, value: string) => data.set(type, value),
            get types() {
                return [...data.keys()];
            },
            files: [],
            items: [],
        };
    };

    beforeEach(async () => {
        await World.clear();
        world = new World();
        // With an address, so that its switch stays off.
        world.api.remotes.add("C:/samples/Shed");
        const other = await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/Shed",
            sync: false,
            make: false,
        });
        shed = other.id;
        world.api.changeOnDisk(GARDEN, "Plan.md", "words");
        world.api.changeOnDisk(GARDEN, "Inbox/Seed.md", "seed");
        world.api.changeOnDisk(shed, "Plan.md", "words");
        world.api.changeOnDisk(shed, "Inbox/Saw.md", "saw");
    });

    it("does not read the files of a closed notebook", async () => {
        const read = vi.spyOn(world.api, "listTree");
        await show();

        expect(row("Shed")).toHaveAttribute("aria-expanded", "false");
        expect(read.mock.calls.map(([id]) => id)).not.toContain(shed);
    });

    it("shows a tree for each open notebook and saves which are open", async () => {
        await show();
        await openShed();

        expect(side().getAllByRole("tree")).toHaveLength(2);
        expect(await saved("open_repos")).toEqual([GARDEN, shed]);
    });

    it("stays open with the eye, and keeps the open tab", async () => {
        await show();
        await openShed();
        await fireEvent.click(block("Shed").getByRole("treeitem", { name: "Plan" }));
        await waitFor(() => expect(target()?.repoId).toBe(shed));

        await fireEvent.click(side().getByRole("button", { name: "Hide Shed" }));
        await side().findByRole("button", { name: "Show Shed" });

        expect(row("Shed")).toHaveAttribute("aria-expanded", "true");
        expect(row("Shed")).not.toHaveAttribute("aria-disabled");
        expect(block("Shed").getByRole("treeitem", { name: "Plan" })).toBeInTheDocument();
        expect(target()?.repoId).toBe(shed);
    });

    it("opens a hidden notebook and its files, and leaves it hidden", async () => {
        await world.services.shown.toggle(shed);
        const read = vi.spyOn(world.api, "listTree");
        await show();
        expect(row("Shed")).toHaveAttribute("aria-expanded", "false");
        expect(read.mock.calls.map(([id]) => id)).not.toContain(shed);

        await fireEvent.click(await openShed());

        await waitFor(() => expect(target()).toMatchObject({ repoId: shed, path: "Plan.md" }));
        expect(world.services.shown.isShown(shed)).toBe(false);
        await waitFor(() => expect(get(world.services.looks.looks)[shed]).toBeDefined());
    });

    it("keeps a closed notebook closed with the eye", async () => {
        await show();

        await fireEvent.click(side().getByRole("button", { name: "Hide Shed" }));
        await side().findByRole("button", { name: "Show Shed" });

        expect(row("Shed")).toHaveAttribute("aria-expanded", "false");
    });

    it("shows a file of a hidden notebook in the sidebar, and leaves it hidden", async () => {
        await show();
        await openShed();
        await fireEvent.click(block("Shed").getByRole("treeitem", { name: "Plan" }));
        await waitFor(() => expect(target()?.repoId).toBe(shed));
        await fireEvent.click(row("Shed"));
        await world.services.shown.toggle(shed);

        await new FileActions(world.services).showInSidebar(
            get(world.services.tabs.state).activeId!,
        );

        await waitFor(() => expect(row("Shed")).toHaveAttribute("aria-expanded", "true"));
        expect(world.services.shown.isShown(shed)).toBe(false);
    });

    it("takes a dropped file in a hidden notebook", async () => {
        await world.services.shown.toggle(shed);
        await show();
        const file = new File(["x"], "leaf.png", { type: "image/png" });
        const data = { types: ["Files"], files: [file], items: [], getData: () => "" };

        await fireEvent.drop(row("Shed"), { dataTransfer: data });

        await waitFor(async () => expect(await paths(shed)).toContain("leaf.png"));
    });

    it("selects the same path only in its own notebook", async () => {
        await show();
        await openShed();
        await fireEvent.click(block("Shed").getByRole("treeitem", { name: "Plan" }));

        await waitFor(() =>
            expect(block("Shed").getByRole("treeitem", { name: "Plan" })).toHaveAttribute(
                "aria-selected",
                "true",
            ),
        );
        expect(block("Sample notes").getByRole("treeitem", { name: "Plan" })).toHaveAttribute(
            "aria-selected",
            "false",
        );
    });

    it("lists the pins of all shown notebooks together, also of a closed one", async () => {
        await world.api.setPin(GARDEN, "Plan.md", true);
        await world.api.setPin(shed, "Inbox/Saw.md", true);
        const read = vi.spyOn(world.api, "listTree");
        await show();

        const pinned = await side().findByRole("group", { name: "Pinned" });
        await within(pinned).findByRole("button", { name: "Saw" });
        expect(within(pinned).getByRole("button", { name: "Plan" })).toBeInTheDocument();
        expect(read.mock.calls.map(([id]) => id)).not.toContain(shed);
        await fireEvent.click(within(pinned).getByRole("button", { name: "Saw" }));
        await waitFor(() => expect(target()?.repoId).toBe(shed));

        await fireEvent.click(side().getByRole("button", { name: "Hide Shed" }));
        expect(within(pinned).queryByRole("button", { name: "Saw" })).toBeNull();
    });

    it("moves through the notebooks and their files with the arrow keys", async () => {
        await show();
        await openShed();
        const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
        const first = block("Sample notes").getAllByRole("treeitem")[0];
        row("Sample notes").focus();

        await press("ArrowDown");
        await waitFor(() => expect(document.activeElement).toBe(first));
        await press("ArrowUp");
        await waitFor(() => expect(document.activeElement).toBe(row("Sample notes")));
        await press("End");
        await waitFor(() => expect(document.activeElement).toHaveAccessibleName("Plan"));
        await press("ArrowUp");
        await press("ArrowUp");
        await waitFor(() => expect(document.activeElement).toBe(row("Shed")));
        await press("ArrowUp");
        const last = block("Sample notes").getAllByRole("treeitem").at(-1)!;
        await waitFor(() => expect(document.activeElement).toBe(last));
        await press("ArrowDown");
        await waitFor(() => expect(document.activeElement).toBe(row("Shed")));
        await press("ArrowLeft");
        expect(row("Shed")).toHaveAttribute("aria-expanded", "false");
    });

    it("refuses a file that is dragged into another notebook", async () => {
        await show();
        await openShed();
        const move = vi.spyOn(world.api, "renameEntry");
        const data = new Map<string, string>();
        const dataTransfer = {
            setData: (type: string, value: string) => data.set(type, value),
            get types() {
                return [...data.keys()];
            },
            files: [],
            items: [],
        };
        await fireEvent.dragStart(block("Sample notes").getByRole("treeitem", { name: "Plan" }), {
            dataTransfer,
        });
        const folder = block("Shed").getByRole("treeitem", { name: "Inbox" });

        const taken = !(await fireEvent.dragOver(folder, { dataTransfer }));
        await fireEvent.drop(folder, { dataTransfer });

        expect(taken).toBe(false);
        expect(folder).not.toHaveAttribute("data-drop-target");
        expect(move).not.toHaveBeenCalled();
    });

    it("groups the ideas of the Inbox by notebook", async () => {
        await show();
        await fireEvent.click(side().getByRole("button", { name: "Inbox" }));

        const garden = await side().findByRole("group", { name: "Inbox of Sample notes" });
        const tools = await side().findByRole("group", { name: "Inbox of Shed" });
        expect(within(garden).getByRole("button", { name: "Seed" })).toBeInTheDocument();
        await fireEvent.click(within(tools).getByRole("button", { name: "Saw" }));
        await waitFor(() => expect(target()?.repoId).toBe(shed));
        expect(side().getByRole("group", { name: "Inbox of Shed" })).toBeInTheDocument();
    });

    it("tells of ideas in a hidden notebook when one alone is shown", async () => {
        await world.services.shown.toggle(shed);
        await show();
        await fireEvent.click(side().getByRole("button", { name: "Inbox" }));

        expect(await side().findByText("1 idea is in Shed, which is hidden.")).toBeInTheDocument();
        await fireEvent.click(side().getByRole("button", { name: "Show" }));

        expect(await side().findByRole("group", { name: "Inbox of Shed" })).toBeInTheDocument();
    });

    it("makes a new note in the notebook of the open note, else the last used one", async () => {
        await show();
        const create = vi.spyOn(world.api, "createNote");
        const add = async (name: string) => {
            await plus("New note");
            await answer("New note", name);
        };
        await fireEvent.click(row("Shed"));

        await add("One");
        await waitFor(() => expect(create).toHaveBeenLastCalledWith(shed, null, "One"));
        await waitFor(() => expect(target()?.path).toBe("One.md"));

        await world.services.tabs.open(world.note("Plan.md"));
        await waitFor(() => expect(get(world.services.repos.current)).toBe(GARDEN));
        await add("Two");
        await waitFor(() => expect(create).toHaveBeenLastCalledWith(GARDEN, null, "Two"));
    });

    describe("menu", () => {
        it("has its lines in order", async () => {
            await show();
            const menu = await menuOf("Shed");

            expect(menu.getAllByRole("menuitem").map((item) => item.textContent?.trim())).toEqual([
                "Show only this one",
                "Hide",
                "New note",
                "Sync now",
                "Color and icon",
                "Notebook settings",
                "New folder",
                "Add files...",
                "Show in Explorer",
            ]);
        });

        it("shows only this one, and then says Show for a hidden one", async () => {
            await show();
            await fireEvent.click(
                (await menuOf("Shed")).getByRole("menuitem", { name: "Show only this one" }),
            );

            await waitFor(() => expect(world.services.shown.isShown(GARDEN)).toBe(false));
            const menu = await menuOf("Sample notes");
            expect(
                menu
                    .getAllByRole("menuitem")
                    .slice(0, 2)
                    .map((item) => item.textContent?.trim()),
            ).toEqual(["Show", "Show only this one"]);
            await fireEvent.click(menu.getByRole("menuitem", { name: "Show" }));
            await waitFor(() => expect(world.services.shown.isShown(GARDEN)).toBe(true));
        });

        it("syncs that notebook", async () => {
            world.api.setSyncState(shed, { kind: "Idle", at_ms: 1, local: false });
            const sync = vi.spyOn(world.api, "syncNow");
            await show();

            const menu = await menuOf("Shed");
            await fireEvent.click(menu.getByRole("menuitem", { name: "Sync now" }));

            await waitFor(() => expect(sync).toHaveBeenCalledWith(shed));
        });

        it("offers no sync while all sync is off, and the way to the switch", async () => {
            world.api.setSyncState(shed, { kind: "Idle", at_ms: 1, local: false });
            await show();
            await world.services.repos.setSyncPaused(true);

            const menu = await menuOf("Shed");

            expect(menu.getByRole("menuitem", { name: "Sync now" })).toHaveAttribute(
                "aria-disabled",
                "true",
            );
            await fireEvent.click(
                menu.getByRole("menuitem", { name: "Sync of all notebooks is off" }),
            );
            expect(
                await screen.findByRole("switch", { name: "Sync all notebooks" }),
            ).toBeInTheDocument();
        });

        it.each(["Color and icon", "Notebook settings"])(
            "opens the settings of that notebook with %s",
            async (line) => {
                await show();
                await fireEvent.click((await menuOf("Shed")).getByRole("menuitem", { name: line }));

                await waitFor(() => expect(target()?.kind).toBe("repos"));
                expect(get(world.services.repos.current)).toBe(shed);
            },
        );

        it("makes a note in that notebook", async () => {
            await show();
            const create = vi.spyOn(world.api, "createNote");
            await fireEvent.click(
                (await menuOf("Shed")).getByRole("menuitem", { name: "New note" }),
            );
            const dialog = within(await screen.findByRole("dialog"));
            await fireEvent.input(dialog.getByRole("textbox"), { target: { value: "Nail" } });
            await fireEvent.click(dialog.getByRole("button", { name: "New note" }));

            await waitFor(() => expect(create).toHaveBeenCalledWith(shed, null, "Nail"));
        });
    });

    it("adds a notebook from the plus", async () => {
        await show();
        await plus("Add a notebook");

        await waitFor(() => expect(target()?.kind).toBe("repos"));
    });

    it("makes a note in the notebook of the open note, also when that one is hidden", async () => {
        await show();
        const create = vi.spyOn(world.api, "createNote");
        await openShed();
        await fireEvent.click(block("Shed").getByRole("treeitem", { name: "Plan" }));
        await waitFor(() => expect(target()?.repoId).toBe(shed));
        await fireEvent.click(side().getByRole("button", { name: "Hide Shed" }));

        await plus("New note");
        await answer("New note", "Nail");

        await waitFor(() => expect(create).toHaveBeenCalledWith(shed, null, "Nail"));
    });

    it.each([
        ["open", true],
        ["closed", false],
    ])("makes a new note in the right place for a hidden and %s notebook", async (_, open) => {
        await world.services.shown.toggle(shed);
        await show();
        await world.services.repos.select(shed);
        await world.services.opened.toggle(shed, open);
        const create = vi.spyOn(world.api, "createNote");

        await plus("New note");
        await answer("New note", "Nail");

        await waitFor(() =>
            expect(create).toHaveBeenCalledWith(open ? shed : GARDEN, null, "Nail"),
        );
    });

    it("makes a new note in an open notebook when all are hidden", async () => {
        await world.services.shown.toggle(shed);
        await world.services.shown.toggle(GARDEN);
        // No notebook shows its files, so there is no tree to wait for.
        render(AppShell, { props: { services: world.services } });
        await side().findByText("All notebooks are hidden.");
        await world.services.opened.toggle(GARDEN, false);
        await world.services.opened.toggle(shed, true);
        const create = vi.spyOn(world.api, "createNote");

        await plus("New note");
        await answer("New note", "Nail");

        await waitFor(() => expect(create).toHaveBeenCalledWith(shed, null, "Nail"));
    });

    it("offers a gone notebook no new note, folder or file, and the plus skips it", async () => {
        const all = await world.api.listRepos();
        vi.spyOn(world.api, "listRepos").mockResolvedValue(
            all.map((repo) => (repo.id === shed ? { ...repo, missing: true } : repo)),
        );
        await show();
        await fireEvent.click(row("Shed"));
        expect(block("Shed").getByText("The folder of this notebook is gone.")).toBeVisible();
        const create = vi.spyOn(world.api, "createNote");
        await plus("New note");
        await answer("New note", "Nail");
        await waitFor(() => expect(create).toHaveBeenCalledWith(GARDEN, null, "Nail"));

        const menu = await menuOf("Shed");

        for (const name of ["New note", "New folder", "Add files...", "Show in Explorer"]) {
            expect(menu.queryByRole("menuitem", { name })).toBeNull();
        }
    });

    it("searches the notebook of the folder alone, and keeps the last used one", async () => {
        await show();
        await openShed();
        await world.services.repos.select(GARDEN);
        const folder = block("Shed").getByRole("treeitem", { name: "Inbox" });
        await fireEvent.contextMenu(folder);

        await fireEvent.click(screen.getByRole("menuitem", { name: "Search in this folder" }));

        expect(get(world.services.repos.current)).toBe(GARDEN);
        expect(await screen.findByText("in Inbox")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Shed", expanded: false })).toBeInTheDocument();
    });

    it.each(["Color and icon", "Notebook settings"])(
        "shows the notebook of %s also when the settings stand on another one",
        async (line) => {
            await show();
            await choose("Shed", line);
            const main = within(screen.getByRole("main"));
            const page = (name: string) => main.findByRole("heading", { name, level: 1 });
            await page("Shed");
            await fireEvent.click(main.getByRole("button", { name: "All settings" }));
            await fireEvent.click(main.getByRole("button", { name: /^Sample notes/ }));
            await page("Sample notes");

            await choose("Shed", line);

            await page("Shed");
        },
    );

    it("moves a file to the top with a drop on the row of its notebook", async () => {
        await show();
        await openShed();
        await fireEvent.click(block("Shed").getByRole("treeitem", { name: "Inbox" }));
        const move = vi.spyOn(world.api, "renameEntry");
        const dataTransfer = dragged();
        await fireEvent.dragStart(block("Shed").getByRole("treeitem", { name: "Saw" }), {
            dataTransfer,
        });

        expect(await fireEvent.dragOver(row("Sample notes"), { dataTransfer })).toBe(true);
        expect(await fireEvent.dragOver(row("Shed"), { dataTransfer })).toBe(false);
        await fireEvent.drop(row("Shed"), { dataTransfer });

        await waitFor(async () => expect(await paths(shed)).toContain("Saw.md"));
        expect(move).toHaveBeenCalledTimes(1);
    });

    it.each(["drop", "paste"])(
        "adds a file to the top with a %s on the row of a notebook",
        async (way) => {
            await show();
            const file = new File(["x"], "leaf.png", { type: "image/png" });
            const data = { types: ["Files"], files: [file], items: [], getData: () => "" };

            if (way === "drop") await fireEvent.drop(row("Shed"), { dataTransfer: data });
            else await fireEvent.paste(row("Shed"), { clipboardData: data });

            await waitFor(async () => expect(await paths(shed)).toContain("leaf.png"));
            expect(await paths(GARDEN)).not.toContain("leaf.png");
        },
    );

    it("makes a folder at the top from the menu", async () => {
        await show();
        const create = vi.spyOn(world.api, "createFolder");

        await choose("Shed", "New folder");
        await answer("New folder", "Bench");

        await waitFor(() => expect(create).toHaveBeenCalledWith(shed, null, "Bench"));
        expect(await block("Shed").findByRole("treeitem", { name: "Bench" })).toBeInTheDocument();
    });

    it("shows the notebook in the file manager and opens its sync history", async () => {
        world.api.setSyncState(shed, { kind: "Idle", at_ms: 1, local: false });
        const all = await world.api.listRepos();
        vi.spyOn(world.api, "listRepos").mockResolvedValue(
            all.map((repo) =>
                repo.id === shed
                    ? { ...repo, settings: { ...repo.settings, sync_on: true } }
                    : repo,
            ),
        );
        const reveal = vi.spyOn(world.api, "revealEntry");
        await show();

        await choose("Shed", "Show in Explorer");
        await choose("Shed", "Sync history");

        expect(reveal).toHaveBeenCalledWith(shed, null);
        await waitFor(() => expect(target()).toMatchObject({ kind: "history", repoId: shed }));
    });

    it("renames and deletes in the notebook of the row", async () => {
        await show();
        await openShed();
        const plan = () => block("Shed").getByRole("treeitem", { name: "Plan" });
        await fireEvent.keyDown(plan(), { key: "F2" });
        await answer("Rename note", "Bench plan");
        await waitFor(async () => expect(await paths(shed)).toContain("Bench plan.md"));
        expect(await paths(GARDEN)).toContain("Plan.md");

        const made = await block("Shed").findByRole("treeitem", { name: "Bench plan" });
        await fireEvent.keyDown(made, { key: "Delete" });
        const dialog = within(await screen.findByRole("alertdialog"));
        await fireEvent.click(dialog.getByRole("button", { name: "Delete note" }));

        await waitFor(async () => expect(await paths(shed)).not.toContain("Bench plan.md"));
        expect(await paths(GARDEN)).toContain("Plan.md");
    });

    it("drops the row and tree of a removed notebook", async () => {
        await show();
        await openShed();

        await world.services.repos.forget(shed);

        await waitFor(() => expect(side().queryByRole("group", { name: "Shed" })).toBeNull());
        expect(side().getAllByRole("tree")).toHaveLength(1);
    });

    it("has the keys of a row in the grouped Inbox", async () => {
        await show();
        await fireEvent.click(side().getByRole("button", { name: "Inbox" }));
        const seed = await side().findByRole("button", { name: "Seed" });
        const saw = await side().findByRole("button", { name: "Saw" });
        seed.focus();

        await fireEvent.keyDown(seed, { key: "ArrowDown" });
        expect(document.activeElement).toBe(saw);
        await fireEvent.keyDown(saw, { key: "ArrowUp" });
        expect(document.activeElement).toBe(seed);
        await fireEvent.keyDown(seed, { key: "End" });
        await fireEvent.keyDown(saw, { key: "F2" });
        await answer("Rename note", "Blade");
        await waitFor(async () => expect(await paths(shed)).toContain("Inbox/Blade.md"));
        await fireEvent.keyDown(await side().findByRole("button", { name: "Blade" }), {
            key: "Delete",
        });
        const dialog = within(await screen.findByRole("alertdialog"));
        await fireEvent.click(dialog.getByRole("button", { name: "Delete note" }));
        await waitFor(async () => expect(await paths(shed)).not.toContain("Inbox/Blade.md"));
    });

    it("names each tree by its notebook", async () => {
        await show();
        await openShed();

        expect(side().getByRole("tree", { name: "Files of Shed" })).toBeInTheDocument();
    });

    it("says that all are hidden and shows them again", async () => {
        await show();
        await fireEvent.click(side().getByRole("button", { name: "Hide Sample notes" }));
        await fireEvent.click(side().getByRole("button", { name: "Hide Shed" }));

        const words = side().getByText("All notebooks are hidden.");
        // Below the rows, so that none of them moves.
        expect(row("Shed").compareDocumentPosition(words)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(row("Shed")).toBeInTheDocument();
        await fireEvent.click(side().getByRole("button", { name: "Show all" }));

        expect(side().queryByText("All notebooks are hidden.")).toBeNull();
        expect(side().getByRole("button", { name: "Hide Shed" })).toBeInTheDocument();
    });
});
