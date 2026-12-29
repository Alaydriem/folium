import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { describe, expect, it, vi } from "vitest";
import { LibraryFolders } from "../../components/library/LibraryFolders";
import MenuList from "../../components/overlay/MenuList.svelte";
import MenuView from "../../components/overlay/MenuView.svelte";
import OverlayHost from "../../components/overlay/OverlayHost.svelte";
import { Menu } from "../../js/app/overlay/Menu";
import { World } from "../shell/world";
import LibraryHarness from "./LibraryHarness.svelte";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "windows" }));

const paths = [
    "Garden/Beds/North bed/soil.html",
    "Garden/Beds/North bed/sun.html",
    "Garden/Beds/map.html",
    "Garden/plan.html",
    "Kitchen/list.html",
];

const deep = [...paths, "Allotment/Garden/Raised beds/Far bed/rain.html"];

async function library(files = paths) {
    const world = new World();
    vi.spyOn(world.api, "listArtifacts").mockResolvedValue(
        files.map((path) => ({
            path,
            name: path.slice(path.lastIndexOf("/") + 1),
            kind: "Artifact" as const,
            modified_ms: 0,
            preview: null,
            waits: false,
        })),
    );
    vi.spyOn(world.api, "artifactPreview").mockResolvedValue(null as never);
    render(LibraryHarness, { services: world.services });
    await vi.waitFor(() => expect(screen.getAllByText("plan").length).toBeGreaterThan(0));
    return world;
}

let drawn: { unmount: () => void } | undefined;

// Opens the folder menu from its button, and draws it.
async function openMenu(world: World, button: string) {
    await fireEvent.click(screen.getByRole("button", { name: button }));
    const store = world.services.overlays.store;
    const menu = get(store.menu)!;
    drawn?.unmount();
    drawn = render(MenuView, { menu, store });
    return screen.getByRole("menu", { name: "Folder" });
}

const steps = (row: HTMLElement) => row.querySelectorAll(".step").length;
const count = (row: HTMLElement) => row.querySelector(".count")?.textContent;
const label = (row: HTMLElement) => row.querySelector(".label")?.textContent;

describe("folder menu", () => {
    it("puts each folder one step in under its parent, with its count", async () => {
        const world = await library();
        const menu = await openMenu(world, "All folders");
        const rows = within(menu)
            .getAllByRole("menuitemcheckbox")
            .map((row) => `${steps(row)} ${label(row)} ${count(row)}`);
        expect(rows).toEqual([
            "0 All folders 5",
            "0 Garden 4",
            "1 Beds 3",
            "2 North bed 2",
            "0 Kitchen 1",
        ]);
    });

    it("says the place and the count of each row to a screen reader", async () => {
        const world = await library();
        const menu = await openMenu(world, "All folders");
        const names = within(menu)
            .getAllByRole("menuitemcheckbox")
            .map((row) => row.getAttribute("aria-label"));
        expect(names).toEqual([
            "All folders, 5 files",
            "Garden, 4 files",
            "Beds, in Garden, 3 files",
            "North bed, in Garden, Beds, 2 files",
            "Kitchen, 1 file",
        ]);
    });

    it("opens under its button, not over the words of it", async () => {
        const world = await library();
        const button = screen.getByRole("button", { name: "All folders" });
        button.getBoundingClientRect = () => new DOMRect(300, 100, 120, 34);
        await openMenu(world, "All folders");

        expect(get(world.services.overlays.store.menu)?.under).toEqual({
            left: 300,
            top: 138,
        });
    });

    it("marks the open folder, keeps its folder icon and says its place on the button", async () => {
        const world = await library();
        const first = await openMenu(world, "All folders");
        await fireEvent.click(within(first).getByRole("menuitemcheckbox", { name: /^Beds,/ }));
        expect(screen.getByRole("button", { name: "Garden / Beds" })).toBeInTheDocument();

        const menu = await openMenu(world, "Garden / Beds");
        const open = within(menu).getByRole("menuitemcheckbox", { name: /^Beds,/ });
        expect(open).toHaveAttribute("aria-checked", "true");
        expect(open.querySelector(".tick")).not.toBeNull();
        expect(open.querySelectorAll("svg")).toHaveLength(2);
        expect(menu.querySelectorAll(".tick")).toHaveLength(1);
        // The menu starts on the open folder, and the keys go on from there.
        expect(document.activeElement).toBe(open);
        await fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
        expect(document.activeElement).toHaveAccessibleName(/^North bed,/);
        await fireEvent.keyDown(document.activeElement!, { key: "Home" });
        expect(document.activeElement).toHaveAccessibleName(/^All folders,/);
        await fireEvent.keyDown(document.activeElement!, { key: "k" });
        expect(document.activeElement).toHaveAccessibleName(/^Kitchen,/);
        await fireEvent.keyDown(document.activeElement!, { key: "End" });
        expect(document.activeElement).toHaveAccessibleName(/^Kitchen,/);
    });

    it("leaves a menu without steps as it was", () => {
        render(MenuList, {
            entries: [{ label: "Name", icon: "clock", on: true }],
            choose: () => {},
        });
        const row = screen.getByRole("menuitemcheckbox", { name: "Name" });
        expect(row.querySelector(".step, .count, .tick")).toBeNull();
        expect(row.querySelectorAll("svg")).toHaveLength(1);
        expect(row).not.toHaveAttribute("data-current");
    });
});

describe("a menu opened before its list is read", () => {
    it("takes the folders when they come, and stays open with the focus", async () => {
        const world = new World();
        let read = () => {};
        const items = paths.map((path) => ({
            path,
            name: path.slice(path.lastIndexOf("/") + 1),
            kind: "Artifact" as const,
            modified_ms: 0,
            preview: null,
            waits: false,
        }));
        vi.spyOn(world.api, "listArtifacts").mockReturnValue(
            new Promise((resolve) => (read = () => resolve(items))),
        );
        vi.spyOn(world.api, "artifactPreview").mockResolvedValue(null as never);
        render(OverlayHost, { overlays: world.services.overlays });
        await world.services.repos.start();
        render(LibraryHarness, { services: world.services });

        await fireEvent.click(screen.getByRole("button", { name: "All folders" }));
        const menu = screen.getByRole("menu", { name: "Folder" });
        expect(within(menu).getAllByRole("menuitemcheckbox")).toHaveLength(1);
        const focused = document.activeElement;
        expect(focused).toHaveAccessibleName("All folders, 0 files");
        read();

        await vi.waitFor(() =>
            expect(within(menu).getAllByRole("menuitemcheckbox")).toHaveLength(5),
        );
        expect(screen.getByRole("menu", { name: "Folder" })).toBe(menu);
        expect(document.activeElement).toBe(focused);
        expect(focused).toHaveAccessibleName("All folders, 5 files");
        world.services.overlays.contextMenu.close();
    });
});

describe("a menu under its button", () => {
    const bounds = { width: 800, height: 600 };

    it("stands under the button, and moves left only to stay in the window", () => {
        const under = { left: 300, top: 138 };
        expect(Menu.below(under, 460, bounds)).toEqual({ left: 300, top: 138, height: 450 });
        expect(Menu.below({ left: 600, top: 138 }, 460, bounds).left).toBe(328);
    });
});

describe("the folder button", () => {
    it("is read with the whole place of a folder that is cut on it", async () => {
        const world = await library(deep);
        const menu = await openMenu(world, "All folders");
        await fireEvent.click(within(menu).getByRole("menuitemcheckbox", { name: /^Far bed,/ }));

        const button = screen.getByRole("button", {
            name: "Allotment / Garden / Raised beds / Far bed",
        });
        expect(button.querySelector("bdi")).toHaveTextContent("… / Raised beds / Far bed");
        // A narrow screen shows the last folder alone.
        expect(button.querySelector("bdi.last")).toHaveTextContent(/^Far bed$/);
    });
});

describe("the folder on the button", () => {
    it("shows the folder with its parents", () => {
        expect(LibraryFolders.place("Garden/Beds")).toBe("Garden / Beds");
        expect(LibraryFolders.place(".attachments")).toBe("Attachments");
    });

    it("loses its first folders when it is too long, never the last one", () => {
        expect(LibraryFolders.place("Allotment/Garden/Raised beds/North bed")).toBe(
            "… / Raised beds / North bed",
        );
        expect(LibraryFolders.place("Garden/The long bed by the old stone wall")).toBe(
            "… / The long bed by the old stone wall",
        );
        expect(LibraryFolders.place("The long bed by the old stone wall")).toBe(
            "The long bed by the old stone wall",
        );
    });
});

describe("a long menu", () => {
    it("scrolls in itself to the open row, and follows the keys", () => {
        const root = document.createElement("div");
        const list = document.createElement("div");
        list.dataset.menuLevel = "true";
        root.append(list);
        document.body.append(root);
        // Ten rows of 40 px in a list that shows five.
        let scrolled = 0;
        Object.defineProperties(list, {
            scrollHeight: { value: 400 },
            clientHeight: { value: 200 },
            scrollTop: { get: () => scrolled, set: (top: number) => (scrolled = top) },
        });
        list.getBoundingClientRect = () => new DOMRect(0, 0, 200, 200);
        for (let i = 0; i < 10; i++) {
            const row = document.createElement("button");
            row.setAttribute("role", "menuitem");
            row.getBoundingClientRect = () => new DOMRect(0, i * 40 - scrolled, 200, 40);
            if (i === 7) row.dataset.current = "true";
            list.append(row);
        }
        const menu = new Menu(root, { close: () => {}, back: () => false });

        menu.focusFirst();
        expect(document.activeElement).toBe(list.children[7]);
        expect(scrolled).toBe(200);
        fireEvent.keyDown(document.activeElement!, { key: "Home" });
        expect(scrolled).toBe(0);
        fireEvent.keyDown(document.activeElement!, { key: "End" });
        expect(scrolled).toBe(200);

        menu.destroy();
        root.remove();
    });
});
