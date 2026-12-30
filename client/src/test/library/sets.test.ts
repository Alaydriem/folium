import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArtifactSets } from "../../components/library/ArtifactSets";
import { LibraryFolders } from "../../components/library/LibraryFolders";
import type { LibraryView } from "../../components/library/LibraryView";
import { SetPlaces } from "../../components/library/SetPlaces";
import { PhoneShell } from "../../components/phone/PhoneShell";
import { TabState } from "../../components/shell/TabState";
import { MenuBuilder } from "../../js/app/MenuBuilder";
import { Menu } from "../../js/app/overlay/Menu";
import type { ArtifactItem, SetLook, TreeEntry } from "../../js/bindings";
import { World } from "../shell/world";
import { mockInvoke } from "../tauri";
import LibraryHarness from "./LibraryHarness.svelte";
import SetHarness from "./SetHarness.svelte";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "windows" }));

const repoId = "sample";
const SET = "Tools/Icons";

function item(path: string, modified_ms = 0): ArtifactItem {
    const name = path.slice(path.lastIndexOf("/") + 1);
    const kind = name.endsWith(".html") ? "Artifact" : name.endsWith(".pdf") ? "Pdf" : "Image";
    return { path, name, kind, modified_ms, preview: null, waits: false };
}

const FILES = [
    "Tools/Icons/overview.html",
    "Tools/Icons/Herbs/leaf10.png",
    "Tools/Icons/Herbs/leaf2.png",
    "Tools/Icons/Trees/pear.png",
    "Tools/shed.html",
].map((path, at) => item(path, at + 1));

const sets: Record<string, SetLook> = { [SET]: { cover: null } };
const view: LibraryView = { query: "", sort: "changed", kind: "all", folder: "" };

const paths = (entries: { path: string }[]) => entries.map((entry) => entry.path);
const shown = (
    changes: Partial<LibraryView> = {},
    items = FILES,
    marked = sets,
    keys: Set<string> | null = null,
) => paths(LibraryFolders.show(items, { ...view, ...changes }, marked, keys));

describe("the sets of the library", () => {
    it("gives one card with its count for a marked folder", () => {
        const [, set] = LibraryFolders.show(FILES, view, sets);

        expect(shown()).toEqual(["Tools/shed.html", SET]);
        expect(set).toMatchObject({ name: "Icons", modified_ms: 4 });
        expect("files" in set && set.files).toHaveLength(4);
    });

    it("leaves a folder that nobody marked as its files", () => {
        const four = ["a", "b", "c", "d"].map((name) => item(`Seeds/${name}.html`));

        expect(shown({}, four, {})).toHaveLength(4);
    });

    it("puts a new file in the set without an action", () => {
        const [set] = ArtifactSets.group(
            [...FILES, item("Tools/Icons/Trees/plum.png")],
            sets,
        ).filter((entry) => "files" in entry);

        expect("files" in set && set.files).toHaveLength(5);
    });

    it("shows a set of one file as that file, and a set of none as nothing", () => {
        const one = [item("Seeds/a.png")];

        expect(shown({}, one, { Seeds: { cover: null } })).toEqual(["Seeds/a.png"]);
        expect(shown({}, [], { Seeds: { cover: null } })).toEqual([]);
    });

    it("holds no text files, which stay as they are", () => {
        const code: ArtifactItem = { ...item("Tools/Icons/Herbs/water.py"), kind: "Text" };
        const items = [...FILES, code];

        expect(paths(ArtifactSets.inside(items, SET))).not.toContain(code.path);
        expect(ArtifactSets.inside(items, SET)).toHaveLength(4);
        expect(shown({ kind: "Text" }, items)).toContain(code.path);
    });

    it("leaves the attached pictures out", () => {
        const attached = item("Tools/Icons/.attachments/Note.md/a.png");

        expect(shown({}, [...FILES, attached])).toContain(attached.path);
    });

    it("shows the outer of two sets, and the files one by one inside one", () => {
        const both = { [SET]: { cover: null }, "Tools/Icons/Herbs": { cover: null } };

        expect(shown({}, FILES, both)).toEqual(["Tools/shed.html", SET]);
        expect(shown({ folder: "Tools" }, FILES, both)).toEqual(["Tools/shed.html", SET]);
        expect(shown({ folder: SET }, FILES, both)).toHaveLength(4);
        expect(shown({ folder: "Tools/Icons/Herbs" }, FILES, both)).toHaveLength(2);
    });

    it("finds a set by its files and by their kinds", () => {
        const pear = new Set(["Tools/Icons/Trees/pear.png"]);

        expect(shown({}, FILES, sets, pear)).toEqual([SET]);
        expect(shown({}, FILES, sets, new Set())).toEqual([]);
        expect(shown({ kind: "Image" })).toEqual([SET]);
        expect(shown({ kind: "Artifact" })).toEqual(["Tools/shed.html", SET]);
        expect(shown({ kind: "Pdf" })).toEqual([]);
        expect(shown({ kind: "Artifact" }, FILES, sets, pear)).toEqual([]);
    });

    it("orders the files of the page by folder, with 2 before 10", () => {
        const inside = ArtifactSets.inside(FILES, SET);

        expect(paths(ArtifactSets.order(SET, inside))).toEqual([
            "Tools/Icons/overview.html",
            "Tools/Icons/Herbs/leaf2.png",
            "Tools/Icons/Herbs/leaf10.png",
            "Tools/Icons/Trees/pear.png",
        ]);
    });

    it("takes the chosen cover, else a page at the top, a picture there, then any file", () => {
        const cover = (names: string[], chosen: string | null = null) =>
            ArtifactSets.cover(
                SET,
                names.map((name) => item(`${SET}/${name}`)),
                chosen,
            )?.name;

        expect(cover(["a.png", "z.html", "Sub/b.html"])).toBe("z.html");
        expect(cover(["b.pdf", "c.png", "Sub/b.html"])).toBe("c.png");
        expect(cover(["Sub/b.png"])).toBe("b.png");
        expect(cover(["a.png", "z.html"], `${SET}/a.png`)).toBe("a.png");
        expect(cover(["a.png", "z.html"], `${SET}/gone.png`)).toBe("z.html");
        expect(cover([])).toBeUndefined();
    });
});

function entry(path: string, kind: TreeEntry["kind"]): TreeEntry {
    const name = path.slice(path.lastIndexOf("/") + 1);
    return { path, name, kind, modified_ms: 0, note_count: 0, ignored: false };
}

async function world(files = FILES) {
    const made = new World();
    // The search reads the files of the repo, not the list.
    files.forEach(({ path }) => made.api.changeOnDisk(repoId, path, ""));
    vi.spyOn(made.api, "listArtifacts").mockImplementation(async () => files.slice());
    vi.spyOn(made.api, "listTree").mockResolvedValue([
        entry("Tools", "Folder"),
        entry(SET, "Folder"),
        ...files.map((file) => entry(file.path, file.kind)),
    ]);
    vi.spyOn(made.api, "noteLinks").mockResolvedValue({ outgoing: [], incoming: [] });
    vi.spyOn(made.api, "fileUrl").mockResolvedValue("about:blank");
    mockInvoke({
        artifact_access: () => ({ url: "about:blank", external: false, restart: false }),
        artifact_storage_all: () => ({}),
    });
    await made.services.looks.start();
    await made.services.looks.load(repoId);
    return made;
}

const open = (made: World) => TabState.target(made.services.tabs.activeTab());

const labels = (made: World, path: string) =>
    new MenuBuilder(made.services)
        .entry(repoId, entry(path, "Folder"))
        .flatMap((one) => (Menu.isItem(one) ? [one.label] : []));

function pick(made: World, label: string): void {
    const menu = get(made.services.overlays.store.menu)!;
    const found = menu.entries.find((one) => Menu.isItem(one) && one.label === label);
    if (!found || !Menu.isItem(found)) throw new Error(`no menu entry ${label}`);
    found.pick!(found);
}

describe("the card of a set", () => {
    beforeEach(() => World.clear());

    it("says its count and opens the set", async () => {
        // The card reads its notes when it comes into view, which no test can scroll to.
        vi.stubGlobal("IntersectionObserver", undefined);
        const made = await world();
        await made.services.looks.markSet(repoId, SET, true);
        render(LibraryHarness, { services: made.services });

        const card = await screen.findByRole("button", { name: "Icons, set of 4 files" });
        await vi.waitFor(() =>
            expect(card).toHaveTextContent("Set of 4 files, not used in a note"),
        );
        expect(screen.queryByText("pear")).toBeNull();
        await fireEvent.click(card);

        await vi.waitFor(() => expect(open(made)).toMatchObject({ kind: "set", path: SET }));
        vi.unstubAllGlobals();
    });

    it("asks for the picture of its cover again when the cover changed", async () => {
        vi.stubGlobal("IntersectionObserver", undefined);
        const files = FILES.slice();
        const made = await world(files);
        const asked: (string | undefined)[] = [];
        made.api.artifactPreview = async (_?: string, path?: string) => {
            asked.push(path);
            return "about:blank";
        };
        const taken = () => asked.filter((path) => path === FILES[0].path);
        vi.mocked(made.api.listArtifacts).mockImplementation(async () =>
            files.map((file) => ({ ...file })),
        );
        await made.services.looks.markSet(repoId, SET, true);
        render(LibraryHarness, { services: made.services });
        const card = await screen.findByRole("button", { name: "Icons, set of 4 files" });
        await vi.waitFor(() => expect(card.querySelector("img")).not.toBeNull());
        const before = taken().length;

        files[0] = { ...files[0], modified_ms: 99 };
        made.api.events.emitRepoChanged({
            repo_id: repoId,
            paths: [files[0].path],
            source: "Outside",
        });

        await vi.waitFor(() => expect(taken()).toHaveLength(before + 1));
        vi.unstubAllGlobals();
    });

    it("has the folder menu, which takes the mark away", async () => {
        const made = await world();
        await made.services.looks.markSet(repoId, SET, true);
        render(LibraryHarness, { services: made.services });

        await fireEvent.contextMenu(
            await screen.findByRole("button", { name: "Icons, set of 4 files" }),
        );
        // The menu waits for the folders of the notebook.
        await vi.waitFor(() => expect(get(made.services.overlays.store.menu)).toBeTruthy());
        pick(made, "Show the files one by one");

        await vi.waitFor(() =>
            expect(screen.getByRole("button", { name: /^pear,/ })).toBeVisible(),
        );
    });
});

describe("the folder menu", () => {
    beforeEach(() => World.clear());

    it("marks a folder and takes the mark away, but not the top of the repo", async () => {
        const made = await world();
        const mark = vi.spyOn(made.api, "markSet");

        expect(labels(made, "")).not.toContain("Show as one artifact");
        expect(labels(made, SET)).toContain("Show as one artifact");
        await made.services.looks.markSet(repoId, SET, true);
        await vi.waitFor(() => expect(labels(made, SET)).toContain("Show the files one by one"));
        expect(mark).toHaveBeenCalledWith(repoId, SET, true);
    });
});

async function page(files = FILES, phone = false) {
    const made = await world(files);
    await made.services.looks.markSet(repoId, SET, true);
    const shell = phone ? new PhoneShell(made.services) : undefined;
    shell?.start();
    await made.services.tabs.open({ kind: "set", repoId, path: SET });
    render(SetHarness, { services: made.services, phone: shell });
    await screen.findByRole("button", { name: "pear" });
    return { made, shell };
}

const tiles = () =>
    Array.from(document.querySelectorAll("[data-set-tile]"), (tile) => tile.textContent?.trim());

describe("the page of a set", () => {
    beforeEach(() => World.clear());

    it("asks for the copy of a large cover that no tile has asked for", async () => {
        // No card comes into view, so only the cover can ask.
        vi.stubGlobal(
            "IntersectionObserver",
            class {
                observe(): void {}
                disconnect(): void {}
            },
        );
        // Pictures only, so that one of them is the cover.
        const files = FILES.filter((file) => !file.path.endsWith("overview.html")).map((file) => ({
            ...file,
            waits: true,
        }));
        const made = await world(files);
        const asked = vi.spyOn(made.api, "artifactPreview").mockResolvedValue(null);
        await made.services.looks.markSet(repoId, SET, true);
        await made.services.tabs.open({ kind: "set", repoId, path: SET });
        render(SetHarness, { services: made.services });

        await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
        expect(String((asked.mock.calls[0] as unknown[])[1])).toMatch(/^Tools\/Icons\/.*\.png$/);
        vi.unstubAllGlobals();
    });

    it("shows the name, the place, the count, and the files by folder", async () => {
        await page();

        expect(screen.getByRole("heading", { level: 1, name: "Icons" })).toBeVisible();
        expect(screen.getByText("Tools")).toBeInTheDocument();
        expect(screen.getByText("4 files")).toBeInTheDocument();
        expect(tiles()).toEqual(["overview", "leaf2", "leaf10", "pear"]);
        expect(screen.getByRole("group", { name: "Herbs, 2 files" })).toBeInTheDocument();
        expect(await screen.findByTitle("overview.html")).toBeInTheDocument();
    });

    it("follows a new file", async () => {
        const files = FILES.slice();
        const { made } = await page(files);

        files.push(item(`${SET}/Trees/plum.png`));
        made.api.events.emitRepoChanged({
            repo_id: repoId,
            paths: [`${SET}/Trees/plum.png`],
            source: "Outside",
        });

        expect(await screen.findByRole("button", { name: "plum" })).toBeInTheDocument();
    });

    it("opens a tile in the same tab, steps through the set and goes back", async () => {
        const { made } = await page();

        await fireEvent.click(screen.getByRole("button", { name: "leaf2" }));
        await vi.waitFor(() =>
            expect(open(made)).toMatchObject({ path: `${SET}/Herbs/leaf2.png`, set: SET }),
        );
        await fireEvent.click(await screen.findByRole("button", { name: "Next" }));
        await vi.waitFor(() => expect(open(made)?.path).toBe(`${SET}/Herbs/leaf10.png`));
        await screen.findByText("3 of 4");
        // The row is a bar of the shown screen, which a message stands above.
        const row = screen.getByRole("button", { name: "Next" }).closest("[data-bar]");
        expect(row).toHaveAttribute("data-bar", "steps");
        await fireEvent.keyDown(window, { key: "ArrowRight" });
        await vi.waitFor(() => expect(open(made)?.path).toBe(`${SET}/Trees/pear.png`));
        await vi.waitFor(() => expect(screen.getByRole("button", { name: "Next" })).toBeDisabled());
        await fireEvent.keyDown(window, { key: "ArrowLeft" });
        await vi.waitFor(() => expect(open(made)?.path).toBe(`${SET}/Herbs/leaf10.png`));

        expect(get(made.services.tabs.state).tabs).toHaveLength(1);
        await made.services.tabs.back();
        expect(open(made)).toMatchObject({ kind: "set", path: SET });
    });

    it("comes back to the same scroll place", async () => {
        const { made } = await page();
        const scroller = () => document.querySelector<HTMLElement>(".set-screen .body")!;
        scroller().scrollTop = 120;
        await fireEvent.scroll(scroller());

        await fireEvent.click(screen.getByRole("button", { name: "pear" }));
        await screen.findByRole("button", { name: "Next" });
        await made.services.tabs.back();

        await screen.findByRole("button", { name: "pear" });
        await vi.waitFor(() => expect(scroller().scrollTop).toBe(120));
    });

    it("goes back from a file to the set on a phone, past the files stepped through", async () => {
        const { made, shell } = await page(FILES, true);

        await fireEvent.click(screen.getByRole("button", { name: "leaf2" }));
        await fireEvent.click(await screen.findByRole("button", { name: "Next" }));
        await vi.waitFor(() => expect(open(made)?.path).toBe(`${SET}/Herbs/leaf10.png`));
        await shell!.back();

        expect(open(made)).toMatchObject({ kind: "set", path: SET });
    });

    it("takes a file as cover, and the first one again", async () => {
        const { made } = await page();
        const choose = vi.spyOn(made.api, "chooseSetCover").mockResolvedValue(undefined);
        const look = vi.spyOn(made.api, "getLook");

        await fireEvent.contextMenu(screen.getByRole("button", { name: "pear" }));
        expect(() => pick(made, "Use the first file as cover")).toThrow();
        pick(made, "Use as cover");
        expect(choose).toHaveBeenLastCalledWith(repoId, SET, `${SET}/Trees/pear.png`);

        look.mockResolvedValue({
            folders: {},
            pins: [],
            covers: {},
            sets: { [SET]: { cover: `${SET}/Trees/pear.png` } },
        });
        await made.services.looks.load(repoId);
        await fireEvent.contextMenu(screen.getByRole("button", { name: "leaf2" }));
        pick(made, "Use the first file as cover");
        expect(choose).toHaveBeenLastCalledWith(repoId, SET, null);
    });

    it("says that the folder is no longer a set when the mark goes", async () => {
        const { made } = await page();

        await made.services.looks.markSet(repoId, SET, false);

        expect(
            await screen.findByText("This folder is no longer shown as one artifact."),
        ).toBeInTheDocument();
        await fireEvent.click(screen.getByRole("button", { name: "Open the library" }));
        await vi.waitFor(() => expect(open(made)).toMatchObject({ kind: "library", path: SET }));
    });

    it("marks the files that a search of the library matched", async () => {
        const made = await world();
        await made.services.looks.markSet(repoId, SET, true);
        const library = render(LibraryHarness, { services: made.services });
        await fireEvent.input(await screen.findByPlaceholderText("Filter by name or folder"), {
            target: { value: "leaf" },
        });
        await fireEvent.click(await screen.findByRole("button", { name: "Icons, set of 4 files" }));
        await vi.waitFor(() => expect(open(made)?.kind).toBe("set"));
        library.unmount();
        render(SetHarness, { services: made.services });

        await screen.findByRole("button", { name: "pear" });
        const marked = () =>
            within(document.body)
                .getAllByRole("button")
                .filter((button) => button.hasAttribute("data-match"))
                .map((button) => button.textContent?.trim());
        await vi.waitFor(() => expect(marked()).toEqual(["leaf2", "leaf10"]));
    });

    it("marks on the page of a set by the names below the set, not by its own", async () => {
        const made = await world();
        await made.services.looks.markSet(repoId, SET, true);
        const search = vi.spyOn(made.api, "search");
        const marked = () =>
            Array.from(document.querySelectorAll("[data-match]"), (tile) =>
                tile.textContent?.trim(),
            );
        SetPlaces.open(repoId, SET, "icons");
        await made.services.tabs.open({ kind: "set", repoId, path: SET });
        const icons = render(SetHarness, { services: made.services });
        await screen.findByRole("button", { name: "pear" });
        await vi.waitFor(() => expect(search).toHaveBeenCalled());
        await search.mock.results[0].value;
        expect(marked()).toEqual([]);
        icons.unmount();

        SetPlaces.open(repoId, SET, "herbs");
        render(SetHarness, { services: made.services });

        await vi.waitFor(() => expect(marked()).toEqual(["leaf2", "leaf10"]));
    });

    it("finds a set by the name of a file in it, and by its own name", async () => {
        const made = await world([...FILES, item("Tools/Icons/Trees/Océane.png", 9)]);
        await made.services.looks.markSet(repoId, SET, true);
        render(LibraryHarness, { services: made.services });
        const field = await screen.findByPlaceholderText("Filter by name or folder");
        const card = () => screen.queryByRole("button", { name: /^Icons, set of/ });
        const other = () => screen.queryByRole("button", { name: /^shed,/ });
        await vi.waitFor(() => expect(other()).not.toBeNull());

        for (const words of ["Oceane", "icons"]) {
            await fireEvent.input(field, { target: { value: "shed" } });
            await vi.waitFor(() => expect(card()).toBeNull());
            await fireEvent.input(field, { target: { value: words } });
            await vi.waitFor(() => expect(other()).toBeNull());
            expect(card()).not.toBeNull();
        }
    });
});

// Says which elements are in view only when a test says so.
class View {
    static all: View[] = [];
    private watched: Element | null = null;

    constructor(private readonly told: (entries: { isIntersecting: boolean }[]) => void) {
        View.all.push(this);
    }

    observe(element: Element): void {
        this.watched = element;
    }

    disconnect(): void {}

    static show(element: Element, seen: boolean): void {
        for (const view of View.all.filter((one) => one.watched === element)) {
            view.told([{ isIntersecting: seen }]);
        }
    }
}

const rest = () => new Promise((done) => setTimeout(done, 30));

describe("the notes of a set card", () => {
    beforeEach(() => World.clear());
    afterEach(() => vi.unstubAllGlobals());

    const many = Array.from({ length: 20 }, (_, at) => item(`${SET}/${at}.png`));

    async function card() {
        vi.stubGlobal("IntersectionObserver", View);
        const made = await world(many);
        await made.services.looks.markSet(repoId, SET, true);
        const answers: (() => void)[] = [];
        const none = { outgoing: [], incoming: [] };
        const links = vi
            .mocked(made.api.noteLinks)
            .mockImplementation(() => new Promise((done) => answers.push(() => done(none))));
        const answer = async () => {
            for (let round = 0; round < 8; round++) {
                answers.splice(0).forEach((done) => done());
                await rest();
            }
        };
        render(LibraryHarness, { services: made.services });
        const shown = await screen.findByRole("button", { name: "Icons, set of 20 files" });
        const notesChange = () =>
            made.api.events.emitRepoChanged({
                repo_id: repoId,
                paths: ["Seeds.md"],
                source: "Outside",
            });
        return { shown, links, answer, notesChange };
    }

    it("are not asked for again while the files and the notes are the same", async () => {
        const { shown, links, answer, notesChange } = await card();

        View.show(shown, true);
        await answer();
        View.show(shown, false);
        View.show(shown, true);
        await answer();
        expect(links).toHaveBeenCalledTimes(20);

        notesChange();
        await answer();
        expect(links).toHaveBeenCalledTimes(40);
    });

    it("are left by a read that a newer one replaces", async () => {
        const { shown, links, answer, notesChange } = await card();

        View.show(shown, true);
        await rest();
        notesChange();
        await rest();
        await answer();

        // The first round of the old read, and all of the new one.
        expect(links).toHaveBeenCalledTimes(36);
    });
});

describe("a set with no file left", () => {
    beforeEach(() => World.clear());

    it.each([
        ["the nearest folder that is there", [entry("Tools", "Folder")], "Tools"],
        ["the top when none is", [], undefined],
    ])("says so and opens the library at %s", async (_, tree, at) => {
        const files = FILES.slice();
        const { made } = await page(files);

        vi.mocked(made.api.listTree).mockResolvedValue(tree);
        await made.services.tree.load(repoId);
        files.length = 0;
        made.api.events.emitRepoChanged({ repo_id: repoId, paths: [SET], source: "Outside" });

        expect(await screen.findByText("This folder is gone or empty.")).toBeInTheDocument();
        await fireEvent.click(screen.getByRole("button", { name: "Open the library" }));
        await vi.waitFor(() => expect(open(made)?.kind).toBe("library"));
        expect(open(made)?.path).toBe(at);
        expect(made.services.looks.setOf(repoId, SET)).not.toBeNull();
    });
});

describe("the steps under a file of a set", () => {
    beforeEach(() => World.clear());

    it("stay, with the focus on the button, while the next file loads", async () => {
        const { made } = await page();
        await fireEvent.click(screen.getByRole("button", { name: "leaf2" }));
        const next = await screen.findByRole("button", { name: "Next" });
        vi.mocked(made.api.listArtifacts).mockImplementation(() => new Promise(() => {}));

        next.focus();
        await fireEvent.click(next);

        await vi.waitFor(() => expect(screen.getByText("3 of 4")).toBeInTheDocument());
        await vi.waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole("button", { name: "Next" })),
        );
        // The last file has no next one, so the focus goes to the other button.
        await fireEvent.click(document.activeElement!);
        await vi.waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole("button", { name: "Previous" })),
        );
    });

    it("leave the arrow keys alone for a file that is not in the set", async () => {
        const { made } = await page();
        await made.services.tabs.open({
            kind: "artifact",
            repoId,
            path: "Tools/shed.html",
            set: SET,
        });
        await screen.findByRole("heading", { name: "shed" });

        expect(await fireEvent.keyDown(window, { key: "ArrowRight" })).toBe(true);
    });
});
