import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { MoveRequests } from "../../js/app/files/MoveRequests";
import { AppStore } from "../../js/app/services/AppStore";
import type { EntryKind, TreeEntry } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { FakeNotes } from "../fake_notes";
import { World } from "../shell/world";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "windows" }));

// The back gesture of Android, as the window would hand it to the page.
const android = vi.hoisted(() => ({ back: null as null | (() => void) }));
vi.mock("@tauri-apps/api/app", async (original) => ({
    ...(await original<object>()),
    onBackButtonPress: async (back: () => void) => {
        android.back = back;
        return { unregister: async () => {} };
    },
}));

const REPO = FakeApi.REPO_ID;

const GARDEN = [
    "Welcome.md",
    "Beds/Water plan.md",
    "Beds/North bed.md",
    "Beds/Seedlings/Basil.md",
    "Plants/Mint.md",
    "Plants/Seed orders/Spring.md",
    "Plants/Seed orders/Last year/Autumn.md",
    "Tools/Rake.md",
    "Tools/Shed/Old seed lists/Peas.md",
];

const entry = (path: string, kind: EntryKind = "Note"): TreeEntry => ({
    path,
    name: path.slice(path.lastIndexOf("/") + 1),
    kind,
    modified_ms: 0,
    note_count: 0,
    ignored: false,
});
const WATER = entry("Beds/Water plan.md");

interface Options {
    width?: number;
    mobile?: boolean;
    // The folders that were moved to last, as an earlier start of the app left them.
    kept?: string[];
}

async function show({ width = 1200, mobile = false, kept }: Options = {}) {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
    await World.clear();
    if (kept) {
        const store = await AppStore.load();
        await store.set("move-folders", { [REPO]: kept });
        await store.save();
    }
    const world = new World(mobile);
    // The notes and folders of the sample make way for the garden.
    for (const path of FakeNotes.files().keys()) await world.api.deleteEntry(REPO, path);
    GARDEN.forEach((path) => world.api.changeOnDisk(REPO, path, "A note."));
    const [repo] = await world.api.listRepos();
    await world.api.updateRepo(REPO, "Garden", repo.settings);
    render(AppShell, { props: { services: world.services } });
    await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    return world;
}

const ask = (entries: TreeEntry[] = [WATER], done?: (moved: boolean) => void) =>
    MoveRequests.shared.ask({ repoId: REPO, entries, done });
const field = () => screen.findByRole<HTMLInputElement>("combobox");
const type = async (value: string) => fireEvent.input(await field(), { target: { value } });
const press = async (key: string) => fireEvent.keyDown(await field(), { key });
const text = (element: Element) => element.textContent!.replace(/\s+/g, " ").trim();
const options = () => screen.queryAllByRole("option").map(text);
const chosen = () => text(screen.getByRole("option", { selected: true }));
const paths = async (world: World) => (await world.api.listTree(REPO)).map((one) => one.path);
const dialog = () => screen.queryByRole("dialog", { name: "Move to..." });
// The rows of one part of the list, between its heading and the next one.
function part(heading: string): string[] {
    const found: string[] = [];
    let next = screen.getByText(heading).nextElementSibling;
    for (; next?.getAttribute("role") === "option"; next = next.nextElementSibling) {
        found.push(text(next));
    }
    return found;
}

afterEach(() => {
    vi.restoreAllMocks();
    android.back = null;
});

describe("the window Move to", () => {
    it("before_typing", async () => {
        // "Beds" holds the file.
        const world = await show({
            kept: ["Tools", "Beds", "Plants/Seed orders", ""],
        });
        await world.services.folderUses.used(REPO, "Plants");

        ask();

        const window = within(await screen.findByRole("dialog", { name: "Move to..." }));
        await waitFor(() => expect(options().length).toBeGreaterThan(0));
        expect(window.getByText("Move Water plan")).toBeInTheDocument();
        expect(window.getByText("now in Beds")).toBeInTheDocument();
        expect((await field()).placeholder).toBe("Find a folder in Garden");
        expect(part("Used last")).toEqual([
            "Plants 3 files",
            "Tools 2 files",
            "Seed orders Plants 2 files",
            "Top of the notebook 1 file",
        ]);
        expect(part("All folders").slice(0, 3)).toEqual([
            "Top of the notebook 1 file",
            "Seedlings Beds 1 file",
            "Plants 3 files",
        ]);
        expect(screen.queryByRole("option", { name: /New folder/ })).toBeNull();
        expect(window.getByText("Up and Down to choose")).toBeInTheDocument();
        expect(window.getByText("Enter to move")).toBeInTheDocument();
        expect(window.getByText("Esc to close")).toBeInTheDocument();
    });

    it("shows the kept folders when it is the first thing that is opened", async () => {
        // "Gone" is no folder any more.
        await show({ kept: ["Gone", "Tools"] });

        ask();

        await waitFor(() => expect(part("Used last")).toEqual(["Tools 2 files"]));
    });

    it("typing_finds", async () => {
        await show();
        ask();

        await type("seed");

        await waitFor(() => expect(screen.getByText("4 found")).toBeInTheDocument());
        expect(screen.queryByText("All folders")).toBeNull();
        expect(options()).toEqual([
            "Seed orders Plants 2 files",
            "Seedlings Beds 1 file",
            "Old seed lists Tools / Shed 1 file",
            "Last year Plants / Seed orders 1 file",
            'New folder "seed" at the top of Garden',
        ]);
        const marked = screen
            .getAllByRole("option")
            .map((row) => [...row.querySelectorAll("mark")].map((mark) => mark.textContent));
        expect(marked).toEqual([["Seed"], ["Seed"], ["seed"], ["Seed"], []]);
    });

    it("marks the letters of each part of a typed path", async () => {
        await show();
        ask();

        await type("plants/seed");

        await waitFor(() => expect(screen.getByText("1 found")).toBeInTheDocument());
        const row = screen.getAllByRole("option")[0];
        expect([...row.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual([
            "Seed",
            "Plants",
        ]);
    });

    it("moves with a click, and then says that it moved", async () => {
        const world = await show();
        const done = vi.fn();
        ask([WATER], done);

        await fireEvent.click(await screen.findByRole("option", { name: /Seedlings/ }));

        await waitFor(() => expect(done).toHaveBeenCalledWith(true));
        expect(await paths(world)).toContain("Beds/Seedlings/Water plan.md");
        expect(dialog()).toBeNull();
    });

    it("moves to the top of the notebook", async () => {
        const world = await show();
        const move = vi.spyOn(world.api, "renameEntry");
        ask();

        await fireEvent.click(await screen.findByRole("option", { name: /Top of the notebook/ }));

        await waitFor(() => expect(move).toHaveBeenCalled());
        await waitFor(async () => expect(await paths(world)).toContain("Water plan.md"));
    });

    it("the_last_row_makes_a_folder", async () => {
        const world = await show();
        ask();

        await type("Herbs");
        await waitFor(() => expect(options()).toEqual(['New folder "Herbs" at the top of Garden']));
        await type("plants/seed orders");
        await waitFor(() => expect(options()).toEqual(["Seed orders Plants 2 files"]));
        // The folder of the file is one too, though the list does not have it.
        await type("beds");
        await waitFor(() => expect(options()).toEqual(["Seedlings Beds 1 file"]));
        await type("plants/Seedlings");
        await waitFor(() => expect(options()).toEqual(['New folder "plants/Seedlings" in Plants']));

        await press("Enter");

        await waitFor(async () =>
            expect(await paths(world)).toContain("Plants/Seedlings/Water plan.md"),
        );
    });

    it("moves into the folder of a typed path", async () => {
        const world = await show();
        ask();

        await type("plants/seed orders");
        await press("Enter");

        await waitFor(async () =>
            expect(await paths(world)).toContain("Plants/Seed orders/Water plan.md"),
        );
    });

    it("offers no new folder inside a folder that moves", async () => {
        await show();
        ask([entry("Plants", "Folder")]);

        await type("PLANTS/Herbs");

        await waitFor(() => expect(screen.getByText("0 found")).toBeInTheDocument());
        expect(options()).toEqual([]);
    });

    it("keys", async () => {
        const world = await show();
        const opener = document.body.appendChild(document.createElement("button"));
        opener.focus();
        const done = vi.fn();
        ask([WATER], done);
        await type("seed");
        await waitFor(() => expect(options()).toHaveLength(5));
        const input = await field();
        await waitFor(() => expect(input).toHaveFocus());
        expect(input).toHaveAttribute("aria-expanded", "true");
        expect(input.getAttribute("aria-activedescendant")).toBe(
            screen.getByRole("option", { selected: true }).id,
        );
        expect(screen.getByRole("listbox").id).toBe(input.getAttribute("aria-controls"));

        await press("ArrowUp");
        expect(chosen()).toContain("New folder");
        await press("ArrowDown");
        expect(chosen()).toContain("Seed orders Plants");
        await press("Escape");

        await waitFor(() => expect(dialog()).toBeNull());
        expect(opener).toHaveFocus();
        expect(done).toHaveBeenCalledWith(false);
        expect(get(MoveRequests.shared.open)).toBeNull();
        expect(await paths(world)).toContain("Beds/Water plan.md");

        ask();
        await type("seedl");
        await waitFor(() => expect(options()).toHaveLength(2));
        await press("Enter");
        await waitFor(async () =>
            expect(await paths(world)).toContain("Beds/Seedlings/Water plan.md"),
        );
        opener.remove();
    });

    it("waits with an Enter for the answer to the typed words", async () => {
        const world = await show();
        ask();
        await waitFor(() => expect(options().length).toBeGreaterThan(0));

        await type("last year");
        await press("Enter");

        await waitFor(async () =>
            expect(await paths(world)).toContain("Plants/Seed orders/Last year/Water plan.md"),
        );
    });

    it("moves several with one Undo, and names how many", async () => {
        const world = await show();
        const done = vi.fn();
        ask([WATER, entry("Beds/North bed.md")], done);

        expect(await screen.findByText("Move 2 artifacts")).toBeInTheDocument();
        await fireEvent.click(await screen.findByRole("option", { name: /Seedlings/ }));

        await waitFor(() => expect(done).toHaveBeenCalledWith(true));
        expect(await paths(world)).toEqual(
            expect.arrayContaining(["Beds/Seedlings/Water plan.md", "Beds/Seedlings/North bed.md"]),
        );
    });

    it("draws 50 rows, and 50 more near the end of the list", async () => {
        const world = await show();
        for (let at = 0; at < 70; at += 1) {
            world.api.changeOnDisk(REPO, `Rows/Row ${at}/a.md`, "A note.");
        }
        ask();
        await waitFor(() => expect(options()).toHaveLength(50));

        await fireEvent.scroll(screen.getByTestId("folders"));

        await waitFor(() => expect(options().length).toBe(79));
    });

    it("says when the search did not work", async () => {
        const world = await show();
        vi.spyOn(world.api, "search").mockRejectedValue(new Error("no"));

        ask();

        expect(await screen.findByRole("alert")).toHaveTextContent("The search did not work.");
    });

    it("fills a phone, with the path on its own line, and closes with back", async () => {
        await show({ width: 390, mobile: true });
        ask();
        await type("seed");

        await waitFor(() => expect(options()).toContain("Seed orders Garden / Plants 2 files"));
        expect(options().at(-1)).toBe('New folder "seed" in Garden');
        expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
        await waitFor(() => expect(android.back).not.toBeNull());

        android.back!();

        await waitFor(() => expect(dialog()).toBeNull());
    });
});
