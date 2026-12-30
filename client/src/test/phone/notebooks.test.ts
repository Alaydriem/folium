import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import type { Component } from "svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneShell } from "../../components/phone/PhoneShell";
import GraphScreen from "../../components/screens/GraphScreen.svelte";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import NotebooksHarness from "./NotebooksHarness.svelte";
import PageHarness from "./PageHarness.svelte";

const GARDEN = FakeApi.REPO_ID;

describe("the notebooks of a phone", () => {
    let world: World;
    let phone: PhoneShell;
    let shed: string;

    beforeEach(async () => {
        await World.clear();
        world = new World(true);
        // With an address, so that its switch stays off.
        world.api.remotes.add("C:/samples/Shed");
        const other = await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/Shed",
            sync: false,
            make: false,
        });
        shed = other.id;
        world.api.changeOnDisk(GARDEN, "Inbox/Seed.md", "seed");
        world.api.changeOnDisk(shed, "Inbox/Saw.md", "saw");
        world.api.changeOnDisk(shed, "Tools.md", "tools");
        phone = new PhoneShell(world.services);
        phone.start();
        phone.narrow = true;
        await world.services.repos.start();
    });

    const show = (part?: "pages" | "idea" | "picker" | "settings") =>
        render(NotebooksHarness, { props: { services: world.services, phone, part } });
    const place = () => get(phone.state).place;
    const row = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}$`) });
    const entries = () =>
        get(world.services.overlays.store.menu)!.entries.flatMap((entry) =>
            typeof entry === "object" && "label" in entry ? [entry.label] : [],
        );

    it("lists the notebooks with the eye and no count of notes", async () => {
        show();

        expect(screen.getByRole("heading", { name: "Notebooks" })).toBeInTheDocument();
        expect(screen.getByText("All 2 shown")).toBeInTheDocument();
        expect(screen.queryByText(/\d+ notes?/)).toBeNull();

        await fireEvent.click(screen.getByRole("button", { name: "Hide Shed" }));

        expect(await screen.findByText("1 of 2 shown")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Show Shed" })).toBeInTheDocument();
    });

    it("counts the shown notebooks only when there is more than one", async () => {
        show();
        expect(screen.getByText("All 2 shown")).toBeInTheDocument();

        await world.services.repos.forget(shed);

        await waitFor(() => expect(screen.queryByText(/shown$/)).toBeNull());
    });

    it("reads no files of a hidden and closed notebook", async () => {
        await world.services.shown.toggle(shed);
        await world.services.opened.toggle(GARDEN, true);
        const read = vi.spyOn(world.api, "listTree");
        show();

        await waitFor(() => expect(read.mock.calls.map(([id]) => id)).toContain(GARDEN));
        expect(read.mock.calls.map(([id]) => id)).not.toContain(shed);
    });

    it("opens a hidden notebook and its files, and leaves it hidden", async () => {
        await world.services.shown.toggle(shed);
        show();

        await fireEvent.click(row("Shed"));
        await fireEvent.click(await screen.findByRole("treeitem", { name: "Tools" }));

        await waitFor(() =>
            expect(place()).toMatchObject({
                view: "screen",
                target: { repoId: shed, path: "Tools.md" },
            }),
        );
        expect(world.services.shown.isShown(shed)).toBe(false);
        expect(get(world.services.shown.shown).map((one) => one.id)).not.toContain(shed);
        expect(get(world.services.looks.looks)[shed]).toBeDefined();
    });

    it("keeps a notebook open or closed when the eye is pressed", async () => {
        await world.services.opened.toggle(GARDEN, false);
        await world.services.opened.toggle(shed, true);
        show();
        await screen.findByRole("treeitem", { name: "Tools" });

        await fireEvent.click(screen.getByRole("button", { name: "Hide Shed" }));
        await fireEvent.click(screen.getByRole("button", { name: "Hide Sample notes" }));
        await screen.findByRole("button", { name: "Show Sample notes" });

        expect(row("Shed")).toHaveAttribute("aria-expanded", "true");
        expect(screen.getByRole("treeitem", { name: "Tools" })).toBeInTheDocument();
        expect(row("Sample notes")).toHaveAttribute("aria-expanded", "false");
    });

    it("gives a hidden row the same lines as before, and keeps its arrow", async () => {
        show();
        const block = () => row("Shed").closest("[data-block]")!;
        const before = block().textContent;

        await fireEvent.click(screen.getByRole("button", { name: "Hide Shed" }));
        await screen.findByRole("button", { name: "Show Shed" });

        expect(block().textContent).toBe(before);
        expect(row("Shed").querySelector(".arrow svg")).not.toBeNull();
        expect(row("Shed")).not.toHaveAttribute("aria-disabled");
    });

    it("opens the menu of a notebook with a long press", async () => {
        show();

        await fireEvent.contextMenu(row("Shed"));

        expect(entries()).toEqual(
            expect.arrayContaining([
                "Show only this one",
                "Hide",
                "New note",
                "Sync now",
                "Color and icon",
                "Notebook settings",
            ]),
        );
    });

    it("shows the pins of all shown notebooks", async () => {
        await world.api.setPin(GARDEN, "Inbox/Seed.md", true);
        await world.api.setPin(shed, "Tools.md", true);
        show();

        const pinned = within(await screen.findByRole("group", { name: "Pinned" }));
        expect(await pinned.findByRole("button", { name: "Seed" })).toBeInTheDocument();
        expect(pinned.getByRole("button", { name: "Tools" })).toBeInTheDocument();
    });

    it("lists the ideas of all shown notebooks in the Inbox", async () => {
        phone.inbox();
        show();

        expect(await screen.findByRole("button", { name: /Saw/ })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Seed/ })).toBeInTheDocument();

        await world.services.shown.toggle(shed);

        await waitFor(() =>
            expect(screen.queryByRole("button", { name: /Saw/ })).not.toBeInTheDocument(),
        );
    });

    it("opens the list of notebooks of a view as a sheet, which back closes", async () => {
        show("picker");

        await fireEvent.click(screen.getByRole("button", { name: "All shown" }));

        const sheet = screen.getByRole("dialog", { name: "Notebooks in this view" });
        expect(sheet.closest(".bottom-sheet")).not.toBeNull();
        expect(await phone.back()).toBe(true);
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    const idea = async () => {
        const create = vi.spyOn(world.api, "createIdea");
        show("idea");
        const field = screen.getByRole("textbox", { name: "Idea" });
        field.innerText = "Oil the shears";
        await fireEvent.input(field);
        await waitFor(() => expect(create).toHaveBeenCalled(), { timeout: 3000 });
        return create.mock.calls.map(([repoId]) => repoId);
    };

    const keepIdeas = async (id: string) => {
        const app = await world.api.getAppSettings();
        await world.api.setAppSettings({ ...app, ideas_repo: id });
    };

    it("puts an idea into the notebook that was chosen for ideas", async () => {
        await keepIdeas(shed);
        await world.services.repos.select(GARDEN);

        expect(await idea()).toEqual([shed]);
    });

    it("puts an idea into the last notebook used when the chosen one is gone", async () => {
        await keepIdeas("removed");
        await world.services.repos.select(shed);

        expect(await idea()).toEqual([shed]);
    });

    it.each([
        ["open", true],
        ["closed", false],
    ])("puts an idea in the right place for a hidden and %s notebook", async (_, open) => {
        await world.services.shown.toggle(shed);
        await world.services.repos.select(shed);
        await world.services.opened.toggle(shed, open);

        expect(await idea()).toEqual([open ? shed : GARDEN]);
    });

    it("keeps the notebook for ideas in the settings of the device", async () => {
        show("settings");

        const select = await screen.findByRole("combobox", { name: "New ideas go to" });
        await fireEvent.change(select, { target: { value: shed } });

        await waitFor(async () => expect((await world.api.getAppSettings()).ideas_repo).toBe(shed));
    });

    const failing = {
        kind: "NeedsYou" as const,
        deletions: null,
        conflicts: [{ path: "Tools.md" } as never],
        author_missing: false,
    };

    it("still says that a hidden notebook waits for an answer", async () => {
        world.api.setSyncState(shed, failing);
        await world.services.shown.toggle(shed);
        show();

        expect(
            await screen.findByRole("button", { name: "2 versions of a note" }),
        ).toBeInTheDocument();
    });

    it("leads to the switch when sync is off on this device", async () => {
        world.api.remotes.add("C:/samples/Barn");
        await world.api.addRepo({ kind: "Open", root: "C:/samples/Barn", sync: true, make: false });
        await world.services.repos.load();
        await world.services.repos.setSyncPaused(true);
        show();

        await fireEvent.click(
            await screen.findByRole("button", { name: /Sync is off on this device/ }),
        );

        await waitFor(() =>
            expect(get(world.services.settingsPage)).toMatchObject({ repoId: null, part: "sync" }),
        );
        expect(place()).toMatchObject({ view: "screen" });
    });

    it("offers to show all when all notebooks are hidden", async () => {
        await world.services.shown.toggle(shed);
        await world.services.shown.toggle(GARDEN);
        show();

        await fireEvent.click(screen.getByRole("button", { name: "Show all" }));

        expect(await screen.findByText("All 2 shown")).toBeInTheDocument();
    });

    it("opens the notebook after a folder was made from its menu", async () => {
        show();
        await fireEvent.contextMenu(row("Shed"));
        const entry = get(world.services.overlays.store.menu)!.entries.find(
            (one) => typeof one === "object" && "label" in one && one.label === "New folder",
        ) as unknown as { pick: (item: unknown) => void };
        entry.pick(entry);
        await waitFor(() => expect(get(world.services.overlays.store.question)).not.toBeNull());
        get(world.services.overlays.store.question)!.answer(true, "Jars");

        await waitFor(() => expect(row("Shed")).toHaveAttribute("aria-expanded", "true"));
        expect(place()).toEqual({ view: "files" });
    });

    it("stays on the first page when no folder was named", async () => {
        show();
        await fireEvent.contextMenu(row("Shed"));
        const entry = get(world.services.overlays.store.menu)!.entries.find(
            (one) => typeof one === "object" && "label" in one && one.label === "New folder",
        ) as unknown as { pick: (item: unknown) => void };
        entry.pick(entry);
        await waitFor(() => expect(get(world.services.overlays.store.question)).not.toBeNull());
        get(world.services.overlays.store.question)!.answer(false, "");
        await new Promise((done) => setTimeout(done, 50));

        expect(place()).toEqual({ view: "files" });
    });

    it("reads first words of each notebook when one has very many ideas", async () => {
        for (let at = 0; at < 100; at++) {
            world.api.changeOnDisk(GARDEN, `Inbox/Seed ${at}.md`, "seed");
        }
        world.api.changeOnDisk(shed, "Inbox/Nail.md", "nail");
        const read = vi.spyOn(world.api, "openDocument");
        phone.inbox();
        show();

        await waitFor(() => expect(read).toHaveBeenCalledWith(shed, "Inbox/Nail.md"));
    });

    it("leaves the keyboard down over the sheet of many notebooks", async () => {
        for (const name of ["a", "b", "c", "d", "e", "f", "g"]) {
            await world.api.addRepo({ kind: "New", root: `C:/samples/${name}` });
        }
        await waitFor(() => expect(get(world.services.shown.shown)).toHaveLength(9));
        show("picker");

        await fireEvent.click(screen.getByRole("button", { name: "All shown" }));

        const filter = screen.getByRole("searchbox", { name: "Filter notebooks" });
        await waitFor(() =>
            expect(screen.getByRole("checkbox", { name: /^All shown/ })).toHaveFocus(),
        );
        expect(filter).not.toHaveFocus();
    });

    it("drops the sheet when the phone goes to another place", async () => {
        show("picker");
        await fireEvent.click(screen.getByRole("button", { name: "All shown" }));

        phone.inbox();

        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    const missing = async (id: string) => {
        const all = await world.api.listRepos();
        vi.spyOn(world.api, "listRepos").mockResolvedValue(
            all.map((one) => (one.id === id ? { ...one, missing: true } : one)),
        );
        await world.services.repos.load();
    };

    it("puts an idea elsewhere when the folder of the last notebook is gone", async () => {
        await world.services.repos.select(shed);
        await missing(shed);

        expect(await idea()).toEqual([GARDEN]);
    });

    it("says why an idea was not saved, and lets another notebook take it", async () => {
        await world.services.repos.select(shed);
        const make = world.api.createIdea.bind(world.api);
        const create = vi.spyOn(world.api, "createIdea").mockImplementation(async (id, text) => {
            if (id === shed) throw new Error("the disk is full");
            return make(id, text);
        });
        show("idea");
        const field = screen.getByRole("textbox", { name: "Idea" });
        field.innerText = "Oil the shears";
        await fireEvent.input(field);
        const alert = await screen.findByRole("alert", {}, { timeout: 3000 });
        expect(alert).toHaveTextContent("the disk is full");

        await fireEvent.click(screen.getByRole("button", { name: /Shed/ }));
        const entry = get(world.services.overlays.store.menu)!.entries.find(
            (one) => typeof one === "object" && "label" in one && one.label === "Sample notes",
        ) as unknown as { pick: () => void };
        entry.pick();

        await waitFor(() => expect(create.mock.calls.at(-1)![0]).toBe(GARDEN), { timeout: 3000 });
        expect(field.innerText).toBe("Oil the shears");
    });

    it("tells of ideas in a hidden notebook, and shows it", async () => {
        world.api.changeOnDisk(shed, "Inbox/Nail.md", "nail");
        await world.services.shown.toggle(shed);
        phone.inbox();
        show();

        expect(
            await screen.findByText("2 ideas are in Shed, which is hidden."),
        ).toBeInTheDocument();
        await fireEvent.click(screen.getByRole("button", { name: "Show" }));

        expect(await screen.findByRole("button", { name: /Nail/ })).toBeInTheDocument();
        expect(screen.queryByText(/which is hidden/)).not.toBeInTheDocument();
    });

    it("goes back from a notebook of the graph to all notebooks", async () => {
        for (const name of ["a", "b", "c"]) {
            await world.api.addRepo({ kind: "New", root: `C:/samples/${name}` });
        }
        render(PageHarness, {
            props: {
                services: world.services,
                phone,
                page: GraphScreen as unknown as Component<Record<string, unknown>>,
                props: { repoId: GARDEN, active: true },
            },
        });
        await phone.show("graph");
        await fireEvent.click(await screen.findByRole("button", { name: /^Shed/ }));
        await screen.findByRole("button", { name: "All notebooks" });

        expect(await phone.back()).toBe(true);

        expect(await screen.findByText("Click a notebook to see its notes")).toBeInTheDocument();
        expect(place()).toMatchObject({ view: "screen" });
    });

    it("goes from the settings of a notebook back to those of the device", async () => {
        await world.services.openSettings(shed);
        const settings = world.services.settingsPage;
        expect(place()).toMatchObject({ view: "screen" });

        expect(await phone.back()).toBe(true);

        expect(get(settings).repoId).toBeNull();
        expect(place()).toMatchObject({ view: "screen" });
        await phone.back();
        expect(place()).toEqual({ view: "files" });
    });
});
