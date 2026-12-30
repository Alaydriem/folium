import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FileActions } from "../../js/app/FileActions";
import { TabState } from "../../components/shell/TabState";
import { LibraryManager } from "../../js/app/LibraryManager";
import { LibraryShelf } from "../../js/app/LibraryShelf";
import { ViewChoice } from "../../js/app/ViewChoice";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import { mockInvoke } from "../tauri";
import LibraryHarness from "./LibraryHarness.svelte";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "windows" }));

const GARDEN = FakeApi.REPO_ID;

describe("artifacts over several notebooks", () => {
    let world: World;
    let shed: string;

    beforeEach(async () => {
        await World.clear();
        world = new World();
        shed = (
            await world.api.addRepo({
                kind: "Open",
                root: "C:/samples/Shed",
                sync: false,
                make: false,
            })
        ).id;
        for (const id of [GARDEN, shed]) {
            for (const { path } of await world.api.listArtifacts(id)) {
                await world.api.deleteEntry(id, path);
            }
        }
        world.api.changeOnDisk(GARDEN, "Beds/Map.html", "page");
        world.api.changeOnDisk(GARDEN, "Plan.html", "page");
        world.api.changeOnDisk(shed, "Clock.html", "page");
        world.api.changeOnDisk(shed, "Plan.html", "page");
        mockInvoke({
            artifact_access: () => ({ url: "about:blank", external: false, restart: false }),
            artifact_storage_all: () => ({}),
        });
        await world.services.repos.start();
    });

    const shelf = () => {
        const choice = new ViewChoice(world.services.shown.shown);
        const made = new LibraryShelf(
            world.services.shown.shown,
            choice.chosen,
            (id) => new LibraryManager(world.api, id),
        );
        made.shown.subscribe(() => {});
        return { made, choice };
    };
    const names = (made: LibraryShelf) =>
        get(made.shown).map(
            (one) => `${one.repoId === shed ? "shed" : "garden"} ${one.entry.path}`,
        );

    it("sorts the files of two notebooks together", async () => {
        const { made } = shelf();
        await waitFor(() => expect(get(made.state)).toBe("ready"));
        made.sortBy("name");

        await waitFor(() =>
            expect(names(made)).toEqual([
                "shed Clock.html",
                "garden Beds/Map.html",
                "garden Plan.html",
                "shed Plan.html",
            ]),
        );
        expect(get(made.counts)).toEqual({ [GARDEN]: 2, [shed]: 2 });
    });

    it("names a notebook that fails, and keeps the others", async () => {
        const list = world.api.listArtifacts.bind(world.api);
        vi.spyOn(world.api, "listArtifacts").mockImplementation(async (id) => {
            if (id === shed) throw new Error("damaged");
            return list(id);
        });
        const { made } = shelf();

        await waitFor(() => expect(get(made.failed).map((one) => one.name)).toEqual(["Shed"]));
        expect(names(made).sort()).toEqual(["garden Beds/Map.html", "garden Plan.html"]);
    });

    it("has a folder filter only with one notebook chosen", async () => {
        const { made, choice } = shelf();
        await waitFor(() => expect(get(made.state)).toBe("ready"));
        expect(get(made.rows)).toEqual([]);

        choice.toggle(shed);
        expect(get(made.rows).map((row) => row.label)).toContain("Beds");
        made.showFolder("Beds");
        expect(names(made)).toEqual(["garden Beds/Map.html"]);

        choice.toggle(shed);
        expect(get(made.view).folder).toBe("");
        expect(names(made)).toHaveLength(4);
    });

    it("counts no text file, and has the folders of code only under Code", async () => {
        world.api.changeOnDisk(GARDEN, "Tools/water.py", "import json");
        world.api.changeOnDisk(shed, "seed order.txt", "thyme");
        const { made, choice } = shelf();
        await waitFor(() => expect(get(made.state)).toBe("ready"));

        expect(get(made.counts)).toEqual({ [GARDEN]: 2, [shed]: 2 });
        choice.toggle(shed);
        expect(get(made.code)).toBe(true);
        expect(get(made.rows)[0].count).toBe(2);
        expect(get(made.rows).map((row) => row.label)).not.toContain("Tools");

        made.showKind("Text");

        expect(names(made)).toEqual(["garden Tools/water.py"]);
        expect(get(made.rows)[0].count).toBe(1);
        expect(get(made.rows).map((row) => row.label)).toContain("Tools");
    });

    it("clears a chosen folder that has no file of the new kind, and keeps one that has", async () => {
        world.api.changeOnDisk(GARDEN, "Tools/water.py", "import json");
        world.api.changeOnDisk(GARDEN, "Beds/rows.py", "import csv");
        const { made, choice } = shelf();
        await waitFor(() => expect(get(made.state)).toBe("ready"));
        choice.toggle(shed);
        made.showKind("Text");
        made.showFolder("Beds");

        made.showKind("all");

        expect(get(made.view).folder).toBe("Beds");
        made.showKind("Text");
        made.showFolder("Tools");

        made.showKind("all");

        expect(get(made.view).folder).toBe("");
        expect(names(made).sort()).toEqual(["garden Beds/Map.html", "garden Plan.html"]);
    });

    const screenOf = async (path = "", first = /^Clock,/) => {
        // The test page has no layout, so each card counts as in view.
        vi.stubGlobal(
            "IntersectionObserver",
            class {
                constructor(private readonly report: (entries: object[]) => void) {}
                observe(): void {
                    this.report([{ isIntersecting: true }]);
                }
                disconnect(): void {}
            },
        );
        render(LibraryHarness, { services: world.services, path });
        await screen.findByRole("button", { name: first });
    };
    const card = (name: RegExp) => screen.getByRole("button", { name });
    const pick = (name: RegExp) => fireEvent.click(card(name), { ctrlKey: true, detail: 1 });
    const paths = async (id: string) => (await world.api.listTree(id)).map((entry) => entry.path);

    it("names the notebook on each card, and on none with one notebook in view", async () => {
        await screenOf();
        await waitFor(() =>
            expect(card(/^Clock, Shed/)).toHaveTextContent("Shed, not used in a note"),
        );

        await fireEvent.click(screen.getByRole("button", { name: "All shown" }));
        await fireEvent.click(screen.getByRole("checkbox", { name: /^Sample notes/ }));

        await waitFor(() => expect(screen.queryByRole("button", { name: /^Map,/ })).toBeNull());
        expect(card(/^Clock/)).not.toHaveTextContent("Shed,");
        expect(screen.getByRole("button", { name: "All folders" })).toBeVisible();
    });

    it("says that all notebooks are hidden, and shows them again", async () => {
        await screenOf();
        await world.services.shown.toggle(GARDEN);
        await world.services.shown.toggle(shed);

        expect(await screen.findByText("All notebooks are hidden.")).toBeVisible();
        await fireEvent.click(screen.getByRole("button", { name: "Show all" }));

        expect(await screen.findByRole("button", { name: /^Clock,/ })).toBeVisible();
    });

    it("has Move off with files of two notebooks, and says why", async () => {
        await screenOf();
        await pick(/^Clock,/);
        await pick(/^Map,/);

        const bar = within(screen.getByRole("toolbar", { name: "Selected artifacts" }));
        expect(bar.getByRole("button", { name: "Move" })).toBeDisabled();
        expect(bar.getByText("Move works in one notebook")).toBeVisible();
    });

    it("deletes files of two notebooks with one question, and one Undo brings both back", async () => {
        const toast = vi.spyOn(world.services.overlays.toast, "show").mockImplementation(() => {});
        await screenOf();
        // The same path is in both notebooks.
        await pick(/^Plan, Shed/);
        await pick(/^Map,/);
        await fireEvent.keyDown(document.body, { key: "Delete" });

        await waitFor(() => expect(get(world.services.overlays.store.question)).toBeTruthy());
        expect(get(world.services.overlays.store.question)).toMatchObject({
            title: "Delete 2 files from Sample notes and Shed?",
        });
        get(world.services.overlays.store.question)!.answer(true, "");

        await waitFor(async () => expect(await paths(shed)).not.toContain("Plan.html"));
        await waitFor(async () => expect(await paths(GARDEN)).not.toContain("Beds/Map.html"));
        expect(await paths(GARDEN)).toContain("Plan.html");

        await waitFor(() => expect(toast).toHaveBeenCalled());
        const [message, undo] = toast.mock.calls.at(-1)!;
        expect(message).toBe("Deleted 2 artifacts");
        (undo as { run: () => void }).run();
        await waitFor(async () => expect(await paths(shed)).toContain("Plan.html"));
        await waitFor(async () => expect(await paths(GARDEN)).toContain("Beds/Map.html"));
    });

    it("opens a saved tab that has one notebook, with all notebooks in view", async () => {
        await world.services.tabs.open({ kind: "library", repoId: GARDEN });
        await screenOf();

        expect(card(/^Map,/)).toBeVisible();
        expect(TabState.target(world.services.tabs.activeTab())).toEqual({
            kind: "library",
            repoId: GARDEN,
        });
    });

    it("goes back to the tab of the artifacts when another notebook was used last", async () => {
        await world.services.tabs.open({ kind: "library", repoId: GARDEN });

        await world.services.tabs.reveal({ kind: "library", repoId: shed }, { anyRepo: true });

        expect(get(world.services.tabs.state).tabs).toHaveLength(1);
    });

    const cards = () =>
        [...document.querySelectorAll(".artifact-card")]
            .map((one) => one.getAttribute("aria-label")!.split(",")[0])
            .sort();

    it.each([
        ["the folder of", "Beds", ["Map"]],
        ["the top of", "", ["Map", "Plan"]],
    ])("opens at %s a hidden notebook with that notebook alone", async (_, path, names) => {
        await world.services.shown.toggle(GARDEN);

        await screenOf(path, /^Map/);

        await waitFor(() => expect(cards()).toEqual(names));
    });

    it("closes only the list of notebooks with Escape, and keeps the picked cards", async () => {
        await screenOf();
        await pick(/^Clock,/);
        await fireEvent.click(screen.getByRole("button", { name: "All shown" }));

        await fireEvent.keyDown(screen.getByRole("checkbox", { name: /^Shed/ }), {
            key: "Escape",
        });

        expect(screen.queryByRole("dialog", { name: "Notebooks in this view" })).toBeNull();
        expect(screen.getByRole("toolbar", { name: "Selected artifacts" })).toBeVisible();
    });

    it("says whose folders are gone when no notebook in view has one", async () => {
        const list = world.api.listRepos.bind(world.api);
        vi.spyOn(world.api, "listRepos").mockImplementation(async () =>
            (await list()).map((repo) => ({ ...repo, missing: true })),
        );
        await world.services.repos.start();
        render(LibraryHarness, { services: world.services });

        expect(await screen.findByText("The folders of these notebooks are gone")).toBeVisible();
        expect(screen.getByRole("button", { name: "Open settings" })).toBeVisible();
        expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    });

    const two = () => [
        { repoId: GARDEN, entries: [entry("Beds/Map.html")] },
        { repoId: shed, entries: [entry("Clock.html")] },
    ];
    const entry = (path: string) => ({
        path,
        name: path.slice(path.lastIndexOf("/") + 1),
        kind: "Artifact" as const,
        modified_ms: 0,
        note_count: 0,
        ignored: false,
    });
    const question = async () => {
        await waitFor(() => expect(get(world.services.overlays.store.question)).toBeTruthy());
        return get(world.services.overlays.store.question)!;
    };
    const toasts = () =>
        vi.spyOn(world.services.overlays.toast, "show").mockImplementation(() => {});

    it("counts the notebooks in the question when there are three", async () => {
        const other = await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/Pond",
            sync: false,
            make: false,
        });
        world.api.changeOnDisk(other.id, "Fish.html", "page");
        await world.services.repos.load();
        void new FileActions(world.services).deleteAcross([
            ...two(),
            { repoId: other.id, entries: [entry("Fish.html")] },
        ]);

        const asked = await question();

        expect(asked).toMatchObject({ title: "Delete 3 files from 3 notebooks?" });
        asked.answer(false, "");
    });

    it("counts a file that was not deleted, and brings the others back", async () => {
        const toast = toasts();
        const remove = world.api.deleteEntry.bind(world.api);
        vi.spyOn(world.api, "deleteEntry").mockImplementation(async (id, path) => {
            if (id === shed) throw new Error("locked");
            return remove(id, path);
        });
        const done = new FileActions(world.services).deleteAcross(two());
        (await question()).answer(true, "");
        await done;

        const [message, undo] = toast.mock.calls.at(-1)!;
        expect(message).toBe("Deleted 1 artifact. 1 could not be deleted.");
        (undo as { run: () => void }).run();
        await waitFor(async () => expect(await paths(GARDEN)).toContain("Beds/Map.html"));
    });

    it("says in one message how many of two notebooks did not come back", async () => {
        const toast = toasts();
        vi.spyOn(world.api, "restoreTrash").mockRejectedValue(new Error("gone"));
        const done = new FileActions(world.services).deleteAcross(two());
        (await question()).answer(true, "");
        await done;
        const [, undo] = toast.mock.calls.at(-1)!;
        toast.mockClear();

        (undo as { run: () => void }).run();

        await waitFor(() => expect(toast).toHaveBeenCalled());
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(toast.mock.calls).toEqual([["Could not bring 2 artifacts back."]]);
    });

    it("deletes nothing when the second notebook changed during the question", async () => {
        const toast = toasts();
        world.api.changeOnDisk(shed, "Tools/Saw.html", "page");
        const done = new FileActions(world.services).deleteAcross([
            two()[0],
            { repoId: shed, entries: [{ ...entry("Tools"), kind: "Folder" as const }] },
        ]);
        const asked = await question();
        world.api.changeOnDisk(shed, "Tools/Axe.html", "page");
        asked.answer(true, "");
        await done;

        expect(toast).toHaveBeenLastCalledWith("The files changed, so nothing was deleted.");
        expect(await paths(GARDEN)).toContain("Beds/Map.html");
    });
});
