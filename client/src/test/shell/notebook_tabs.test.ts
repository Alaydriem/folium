import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { NotebookMenu } from "../../components/shell/NotebookMenu";
import { TabState } from "../../components/shell/TabState";
import { FakeApi } from "../fake_api";
import { World } from "./world";

const GARDEN = FakeApi.REPO_ID;

describe("tabs and notes of several notebooks", () => {
    let world: World;
    let shed: string;

    const side = () => within(screen.getByRole("navigation", { name: "Sidebar" }));
    const target = () => TabState.target(world.services.tabs.activeTab());
    const tabs = () => get(world.services.tabs.state).tabs.map((tab) => TabState.target(tab)!);
    const current = () => get(world.services.repos.current);
    const openOf = () => get(world.services.opened.open);

    const show = async () => {
        const view = render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        return view;
    };
    const note = (repoId: string, path: string) =>
        world.services.tabs.open({ kind: "note", repoId, path }, { newTab: true });
    const press = (name: string) => fireEvent.click(side().getByRole("button", { name }));

    beforeEach(async () => {
        await World.clear();
        world = new World();
        const other = await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/Shed",
            sync: false,
            make: false,
        });
        shed = other.id;
        world.api.changeOnDisk(GARDEN, "Plan.md", "words");
        world.api.changeOnDisk(shed, "Beds/Saw.md", "saw");
    });

    it("keeps the notebook used last when a tab of all notebooks is chosen", async () => {
        await show();
        await note(shed, "Beds/Saw.md");
        await waitFor(() => expect(current()).toBe(shed));
        if (openOf().includes(GARDEN)) await world.services.opened.toggle(GARDEN);

        for (const kind of ["library", "graph"] as const) {
            await world.services.tabs.reveal({ kind, repoId: GARDEN });
            await waitFor(() => expect(target()?.kind).toBe(kind));

            expect(current()).toBe(shed);
            expect(openOf()).not.toContain(GARDEN);
            expect(new NotebookMenu(world.services).noteTarget()).toBe(shed);
        }
    });

    it("has one Graph tab for all notebooks", async () => {
        await show();
        await press("Graph");
        await waitFor(() => expect(target()?.kind).toBe("graph"));
        await note(shed, "Beds/Saw.md");
        await waitFor(() => expect(current()).toBe(shed));

        await press("Graph");

        await waitFor(() => expect(target()?.kind).toBe("graph"));
        expect(tabs().filter((one) => one.kind === "graph")).toHaveLength(1);
    });

    it("shows the graph of the others when one folder is gone", async () => {
        const all = await world.api.listRepos();
        vi.spyOn(world.api, "listRepos").mockResolvedValue(
            all.map((one) => (one.id === shed ? { ...one, missing: true } : one)),
        );
        await show();

        await world.services.tabs.reveal({ kind: "graph", repoId: shed });

        await waitFor(() => expect(target()?.kind).toBe("graph"));
        expect(screen.queryByText("The folder of this notebook is gone")).not.toBeInTheDocument();
    });

    it("names the notebook in the question for a new note or folder", async () => {
        await show();
        const menu = new NotebookMenu(world.services);
        void menu.newNote(shed);
        await waitFor(() =>
            expect(get(world.services.overlays.store.question)?.title).toBe("New note in Shed"),
        );
        get(world.services.overlays.store.question)!.answer(false, "");
    });

    describe("the open notebooks and folders", () => {
        const foldersOf = (repoId: string) => get(world.services.tree.openFolders)[repoId] ?? [];
        const closeAll = async () => {
            for (const repoId of openOf()) await world.services.opened.toggle(repoId, false);
        };
        const answer = async (title: string, name: string | null) => {
            await waitFor(() =>
                expect(get(world.services.overlays.store.question)?.title).toBe(title),
            );
            get(world.services.overlays.store.question)!.answer(name !== null, name ?? "");
        };
        const pick = (label: string) => {
            for (const entry of new NotebookMenu(world.services).entries(shed)) {
                if (typeof entry === "object" && "label" in entry && entry.label === label) {
                    entry.pick?.(null as never);
                }
            }
        };

        it("stay as they are when a note opens and when its tab closes", async () => {
            await show();
            await closeAll();
            await note(GARDEN, "Plan.md");
            await waitFor(() => expect(current()).toBe(GARDEN));
            await note(shed, "Beds/Saw.md");
            await waitFor(() => expect(current()).toBe(shed));

            world.services.tabs.close(world.services.tabs.activeTab()!.id);
            await waitFor(() => expect(current()).toBe(GARDEN));

            expect(openOf()).toEqual([]);
            expect(foldersOf(shed)).toEqual([]);
        });

        it("show a new note", async () => {
            await show();
            await closeAll();

            void new NotebookMenu(world.services).newNote(shed);
            await answer("New note in Shed", "Rake");

            await waitFor(() => expect(target()?.path).toBe("Rake.md"));
            expect(openOf()).toEqual([shed]);
        });

        it("show a new folder, and stay as they are when it is cancelled", async () => {
            await show();
            await closeAll();

            pick("New folder");
            await answer("New folder in Shed", null);
            await new Promise((done) => setTimeout(done));
            expect(openOf()).toEqual([]);

            pick("New folder");
            await answer("New folder in Shed", "Tools");
            await waitFor(() => expect(openOf()).toEqual([shed]));
        });
    });

    it("tells the notebook of a tab and of a note", async () => {
        await show();
        await note(shed, "Beds/Saw.md");

        const tab = await screen.findByRole("tab", { name: "Saw" });
        expect(tab).toHaveAttribute("title", "Saw \u00b7 Shed");
        expect(tab.querySelector(".dot")).not.toBeNull();

        const place = await waitFor(
            () => {
                const found = document.querySelector<HTMLElement>("article button.notebook");
                expect(found).toHaveTextContent("Shed");
                return found!;
            },
            { timeout: 3000 },
        );
        expect(place.closest("header")).toHaveTextContent("Shed / Beds");
        if (openOf().includes(shed)) await world.services.opened.toggle(shed);
        await fireEvent.click(place);
        await waitFor(() => expect(openOf()).toContain(shed));
    });

    it("tells the notebook of a tab of code", async () => {
        world.api.changeOnDisk(shed, "Beds/water.py", "DRY_DAYS = 3\n");
        await show();
        await world.services.tabs.open({ kind: "code", repoId: shed, path: "Beds/water.py" });

        const tab = await screen.findByRole("tab", { name: "water.py" });
        expect(tab).toHaveAttribute("title", "water.py \u00b7 Shed");
        expect(tab.querySelector(".dot")).not.toBeNull();
    });

    it("says nothing of the notebook when there is one alone", async () => {
        await world.api.removeRepo(shed);
        await show();
        await note(GARDEN, "Plan.md");

        const tab = await screen.findByRole("tab", { name: "Plan" });
        expect(tab).toHaveAttribute("title", "Plan");
        expect(tab.querySelector(".dot")).toBeNull();
        void new NotebookMenu(world.services).newNote(GARDEN);
        await waitFor(() =>
            expect(get(world.services.overlays.store.question)?.title).toBe("New note"),
        );
        expect(document.querySelector("article .notebook")).toBeNull();
    });

    it("keeps the list and the pause when the app settings are damaged", async () => {
        await show();
        await world.services.repos.setSyncPaused(true);
        vi.spyOn(world.api, "getAppSettings").mockRejectedValue(new Error("damaged"));

        await world.services.repos.load();

        expect(get(world.services.repos.failure)).toBeNull();
        expect(get(world.services.repos.repos)).toHaveLength(2);
        expect(get(world.services.repos.paused)).toBe(true);
    });

    it("takes the first shown notebook when the one used last is removed", async () => {
        const third = await world.api.addRepo({ kind: "New", root: "C:/samples/Attic" });
        await show();
        await world.services.shown.toggle(GARDEN);
        await world.services.repos.select(shed);

        await world.api.removeRepo(shed);

        await waitFor(() => expect(current()).toBe(third.id));
    });

    it("counts the ideas of a hidden notebook without reading its tree", async () => {
        world.api.changeOnDisk(GARDEN, "Inbox/Seed.md", "seed");
        world.api.changeOnDisk(shed, "Inbox/Saw.md", "saw");
        await world.services.shown.toggle(shed);
        const tree = vi.spyOn(world.api, "listTree");
        await show();
        await press("Inbox");

        await side().findByText("1 idea is in Shed, which is hidden.");
        expect(tree.mock.calls.map(([id]) => id)).not.toContain(shed);

        world.api.changeOnDisk(shed, "Inbox/Nail.md", "nail");
        await side().findByText("2 ideas are in Shed, which is hidden.");
    });
});
