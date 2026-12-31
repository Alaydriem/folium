import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LibraryFolders } from "../../components/library/LibraryFolders";
import { PhoneShell } from "../../components/phone/PhoneShell";
import FileOrderSetting from "../../components/repos/FileOrderSetting.svelte";
import AppShell from "../../components/shell/AppShell.svelte";
import { FileOrder } from "../../js/app/files/FileOrder";
import { AppStore } from "../../js/app/services/AppStore";
import { TreeManager } from "../../js/app/TreeManager";
import type { TreeEntry } from "../../js/bindings/TreeEntry";
import { FakeApi } from "../fake_api";
import { FakeLayout } from "../phone/fake_layout";
import NotebooksHarness from "../phone/NotebooksHarness.svelte";
import { World } from "../shell/world";
import { PlantedEntries } from "./planted_entries";

const REPO = FakeApi.REPO_ID;

// No order is kept, as on a new device.
const forget = async () => {
    const store = await AppStore.load();
    await store.delete("file_order");
    await FileOrder.kept();
};

// The entries in the order of the paths, each file saved at the time beside it.
const saved = (times: Record<string, number>): TreeEntry[] =>
    PlantedEntries.of(Object.keys(times)).map((entry) => ({
        ...entry,
        modified_ms: times[entry.path] ?? 0,
    }));

const shown = (entries: TreeEntry[], open: string[] = [], order?: "name" | "changed") =>
    TreeManager.lines(entries, open, [], new Set(), new Set(), order).map(
        (line) => line.entry.path,
    );

describe("the order of the files by name", () => {
    beforeEach(forget);

    it("is the one of a new device", () => {
        expect(get(FileOrder.value)).toBe("name");
    });

    it("counts numbers as numbers", () => {
        const entries = PlantedEntries.of(["Session 1.md", "Session 10.md", "Session 2.md"]);

        expect(shown(entries)).toEqual(["Session 1.md", "Session 2.md", "Session 10.md"]);
    });

    it("makes no difference of upper case, lower case and accents", () => {
        const entries = PlantedEntries.of(["basil.md", "Dill.md", "Zinnia.md", "Échalote.md"]);

        expect(shown(entries)).toEqual(["basil.md", "Dill.md", "Échalote.md", "Zinnia.md"]);
    });

    it("compares a note without the ending that the list hides", () => {
        const entries = PlantedEntries.of(["Plan 2.md", "Plan.md"]);

        expect(shown(entries)).toEqual(["Plan.md", "Plan 2.md"]);
    });

    it("has the folders first, in each folder", () => {
        const entries = PlantedEntries.of([
            "Beds/Bed 10/",
            "Beds/Bed 2/",
            "Beds/aster.md",
            "Tools.md",
            "Weeds/",
        ]);

        expect(shown(entries, ["Beds"])).toEqual([
            "Beds",
            "Beds/Bed 2",
            "Beds/Bed 10",
            "Beds/aster.md",
            "Weeds",
            "Tools.md",
        ]);
    });
});

describe("the order of the files by the last change", () => {
    const entries = () =>
        saved({
            "Beds/": 900,
            "Weeds/": 100,
            "Apple.md": 200,
            "Fig.md": 300,
            "Pear.md": 100,
            "Plum.md": 300,
        });

    it("has the newest file first, and equal times by name", () => {
        expect(shown(entries(), [], "changed")).toEqual([
            "Beds",
            "Weeds",
            "Fig.md",
            "Plum.md",
            "Apple.md",
            "Pear.md",
        ]);
    });

    it("keeps the folders first and by name", () => {
        const folders = saved({ "Bed 10/": 900, "Bed 2/": 100, "Note.md": 5000 });

        expect(shown(folders, [], "changed")).toEqual(["Bed 2", "Bed 10", "Note.md"]);
    });
});

describe("a tree that did not change", () => {
    it("is not compared again", () => {
        const entries = PlantedEntries.of(["b.md", "a.md", "c.md"]);
        const compare = vi.spyOn(LibraryFolders, "compare");
        shown(entries);
        expect(compare).toHaveBeenCalled();
        compare.mockClear();

        expect(shown(entries)).toEqual(["a.md", "b.md", "c.md"]);

        expect(compare).not.toHaveBeenCalled();
        compare.mockRestore();
    });
});

describe("the setting of the order of the files", () => {
    beforeEach(forget);

    it("has two choices and saves the one that is chosen", async () => {
        render(FileOrderSetting);
        screen.getByText("Folders come first. For this device.");
        const select = screen.getByRole("combobox", { name: "Order of files" });
        expect(select).toHaveDisplayValue("Name");
        expect([...select.querySelectorAll("option")].map((one) => one.textContent)).toEqual([
            "Name",
            "Last changed",
        ]);

        await userEvent.selectOptions(select, "Last changed");

        const store = await AppStore.load();
        await waitFor(async () => expect(await store.get("file_order")).toBe("changed"));
        expect(get(FileOrder.value)).toBe("changed");
    });

    it("shows what was kept", async () => {
        const store = await AppStore.load();
        await store.set("file_order", "changed");

        render(FileOrderSetting);

        await waitFor(() =>
            expect(screen.getByRole("combobox")).toHaveDisplayValue("Last changed"),
        );
    });

    it("is Name when the kept value is damaged", async () => {
        const store = await AppStore.load();
        await store.set("file_order", "size");

        await expect(FileOrder.kept()).resolves.toBe("name");
    });

    it("keeps a choice that was made while the store was read", async () => {
        const reading = FileOrder.kept();
        const keeping = FileOrder.keep("changed");
        await reading;
        await keeping;

        expect(get(FileOrder.value)).toBe("changed");
    });
});

// The names of the files of a folder, in the order that the list shows them.
const rowsOf = (folder: string) =>
    [...document.querySelectorAll(`[role="treeitem"][data-path^="${folder}/"]`)].map((row) =>
        row.getAttribute("data-path")!.slice(folder.length + 1),
    );

describe("the sidebar", () => {
    let world: World;

    const row = (name: string) => screen.getByRole("treeitem", { name });
    const picked = () => [...get(world.services.tree.picks.state).paths].sort();

    const show = async () => {
        render(AppShell, { props: { services: world.services } });
        await screen.findByRole("treeitem", { name: "Session 2" });
    };

    beforeEach(async () => {
        await World.clear();
        await forget();
        world = new World();
        // Saved in this order, so that the last one is the newest.
        for (const name of ["Session 2", "Session 10", "Session 1"]) {
            world.api.changeOnDisk(REPO, `Beds/${name}.md`, "");
        }
        await world.services.tree.start();
        await world.services.repos.start();
        await world.services.opened.toggle(REPO, true);
        await world.services.tree.load(REPO);
        world.services.tree.toggle(REPO, "Beds", true);
    });
    afterEach(() => vi.restoreAllMocks());

    const byName = ["Session 1.md", "Session 2.md", "Session 10.md"];
    const byChange = ["Session 1.md", "Session 10.md", "Session 2.md"];

    it("is by name, and follows the setting at once without a new read", async () => {
        await show();
        expect(rowsOf("Beds")).toEqual(byName);
        const read = vi.spyOn(world.api, "listTree");

        await FileOrder.keep("changed");
        await tick();

        expect(rowsOf("Beds")).toEqual(byChange);
        expect(read).not.toHaveBeenCalled();
    });

    it("has the kept order from its first read", async () => {
        const store = await AppStore.load();
        await store.set("file_order", "changed");
        const again = new World(false, false, true, world.api);
        await again.services.tree.load(REPO);

        expect(get(FileOrder.value)).toBe("changed");
    });

    it("moves a saved note up, and keeps what is picked and open", async () => {
        await FileOrder.keep("changed");
        await show();
        await fireEvent.click(row("Session 10"), { detail: 1, ctrlKey: true });

        world.api.changeOnDisk(REPO, "Beds/Session 2.md", "more");

        await waitFor(() =>
            expect(rowsOf("Beds")).toEqual(["Session 2.md", "Session 1.md", "Session 10.md"]),
        );
        expect(picked()).toEqual(["Beds/Session 10.md"]);
        expect(row("Beds")).toHaveAttribute("aria-expanded", "true");
    });

    it("picks with Shift and moves with the arrows in the order that it shows", async () => {
        await show();
        await fireEvent.click(row("Session 2"), { detail: 1, ctrlKey: true });

        await fireEvent.click(row("Session 10"), { detail: 1, shiftKey: true });

        expect(picked()).toEqual(["Beds/Session 10.md", "Beds/Session 2.md"]);
        await fireEvent.keyDown(row("Session 1"), { key: "ArrowDown" });
        await waitFor(() => expect(document.activeElement).toBe(row("Session 2")));
    });
});

describe("the file pages of a phone", () => {
    let world: World;
    let phone: PhoneShell;
    let shed: string;

    beforeEach(async () => {
        await World.clear();
        await forget();
        world = new World(true);
        const other = await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/Shed",
            sync: false,
            make: false,
        });
        shed = other.id;
        for (const name of ["Session 2", "Session 10", "Session 1"]) add(`Beds/${name}.md`);
        add("plan.md");
        add("Tools.md");
        phone = new PhoneShell(world.services);
        phone.start();
        phone.narrow = true;
        await world.services.tree.start();
        await world.services.repos.start();
        await world.services.opened.toggle(REPO, false);
        await world.services.opened.toggle(shed, true);
        await world.services.tree.load(shed);
        world.services.tree.toggle(shed, "Beds", true);
    });
    afterEach(() => vi.restoreAllMocks());

    const add = (path: string) => world.api.changeOnDisk(shed, path, "text");
    const show = () =>
        render(NotebooksHarness, { props: { services: world.services, phone, part: "pages" } });
    const scroller = () => document.querySelector<HTMLElement>("[data-scroller]")!;

    it("are in the order of the setting", async () => {
        show();
        await screen.findByRole("treeitem", { name: "Session 2" });
        expect(rowsOf("Beds")).toEqual(["Session 1.md", "Session 2.md", "Session 10.md"]);

        await FileOrder.keep("changed");
        await tick();

        expect(rowsOf("Beds")).toEqual(["Session 1.md", "Session 10.md", "Session 2.md"]);
    });

    it("do not scroll after a saved note that moves up", async () => {
        await FileOrder.keep("changed");
        FakeLayout.install();
        show();
        // The row of the note "Session 10" is the first one in view.
        scroller().scrollTop = 120;
        await fireEvent.scroll(scroller());
        await tick();

        add("Beds/Session 10.md");
        await waitFor(() =>
            expect(rowsOf("Beds")).toEqual(["Session 10.md", "Session 1.md", "Session 2.md"]),
        );
        await new Promise((done) => setTimeout(done, 30));

        expect(scroller().scrollTop).toBe(120);
    });
});
