import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CoverRequests } from "../../js/app/editor/CoverRequests";
import { Menu, type MenuEntry, type MenuItem } from "../../js/app/overlay/Menu";
import { MenuBuilder } from "../../js/app/MenuBuilder";
import { MoveRequests } from "../../js/app/files/MoveRequests";
import { FilePicker } from "../../js/app/files/FilePicker";
import { MapRequests } from "../../js/app/graph/MapRequests";
import type { EntryKind, TreeEntry } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;

const entry = (path: string, kind: EntryKind): TreeEntry => ({
    path,
    name: path.slice(path.lastIndexOf("/") + 1),
    kind,
    modified_ms: 0,
    note_count: 0,
    ignored: false,
});

describe("menus of board 17", () => {
    let world: World;
    let builder: MenuBuilder;

    const items = (menu: MenuEntry[]) => menu.filter((one): one is MenuItem => Menu.isItem(one));
    // Every item does something: it picks, or it opens a list whose items do.
    const labels = (menu: MenuEntry[]) => {
        for (const item of items(menu)) {
            expect(item.pick ?? item.submenu, item.label).toBeTruthy();
            if (item.submenu) items(item.submenu).forEach((sub) => expect(sub.pick).toBeTruthy());
        }
        return items(menu).map((item) => item.label);
    };

    beforeEach(async () => {
        await World.clear();
        world = new World();
        builder = new MenuBuilder(world.services);
        world.api.changeOnDisk(REPO, "Pots/Clay.md", "Red.\n");
        await world.services.tree.load(REPO);
        await world.services.repos.load();
    });

    it("lists a note", () => {
        expect(labels(builder.entry(REPO, entry("Pots/Clay.md", "Note")))).toEqual([
            "Open in a new tab",
            "Open beside",
            "Pin",
            "Rename",
            "Copy link",
            "Copy link for other apps",
            "Choose a cover",
            "Show in graph",
            "Move to...",
            "Duplicate",
            "History",
            "Open with...",
            "Show in Explorer",
            "Delete",
        ]);
    });

    it("offers Unpin for a pinned note", async () => {
        await world.api.setPin(REPO, "Pots/Clay.md", true);
        await world.services.looks.load(REPO);
        const note = builder.entry(REPO, entry("Pots/Clay.md", "Note"));
        expect(labels(note)).toContain("Unpin");
        items(note).find((item) => item.label === "Unpin")!.pick!(items(note)[0]);
        await world.services.looks.load(REPO);
        expect(world.services.looks.isPinned(REPO, "Pots/Clay.md")).toBe(false);
    });

    it("opens the note and asks for its cover picker", async () => {
        const note = builder.entry(REPO, entry("Pots/Clay.md", "Note"));
        items(note).find((item) => item.label === "Choose a cover")!.pick!(items(note)[0]);
        await vi.waitFor(() => expect(world.services.tabs.activeTab()).toBeDefined());
        expect(get(CoverRequests.shared.asked)).toBe(CoverRequests.key(REPO, "Pots/Clay.md"));
        CoverRequests.shared.done();
    });

    it("opens History in the tab of the note", async () => {
        await world.services.tabs.open(world.note("Pots/Clay.md"));
        const tab = world.services.tabs.activeTab()!.id;
        const note = builder.entry(REPO, entry("Pots/Clay.md", "Note"));
        const history = items(note).find((item) => item.label === "History")!;

        history.pick!(history);

        await vi.waitFor(() =>
            expect(world.services.tabs.activeTab()!.history.map((one) => one.kind)).toEqual([
                "note",
                "versions",
            ]),
        );
        expect(world.services.tabs.activeTab()!.id).toBe(tab);
    });

    it("opens the note first when History is asked for another one", async () => {
        await world.services.tabs.open(world.note("Pots/Other.md"));
        const note = builder.entry(REPO, entry("Pots/Clay.md", "Note"));
        const history = items(note).find((item) => item.label === "History")!;

        history.pick!(history);

        await vi.waitFor(() =>
            expect(world.services.tabs.activeTab()!.history.slice(-2)).toEqual([
                world.note("Pots/Clay.md"),
                { kind: "versions", repoId: REPO, path: "Pots/Clay.md" },
            ]),
        );
    });

    it("lists a folder", () => {
        expect(labels(builder.entry(REPO, entry("Pots", "Folder")))).toEqual([
            "New note",
            "New folder",
            "Add files...",
            "Icon and color",
            "Hide from the list",
            "Show as one artifact",
            "Search in this folder",
            "Show on map",
            "Leave out of the graph",
            "Rename",
            "Move to...",
            "Show in Explorer",
            "Delete",
        ]);
    });

    it("offers Show on map only for a folder that the map has", async () => {
        world.api.changeOnDisk(REPO, "Pots/Old/Jug.md", "Blue.\n");
        await world.api.createFolder(REPO, "", "Empty");
        await world.api.setGraphLayout(REPO, {
            placed: [],
            released: [],
            left_out: ["Pots/Old"],
            shown: [],
        });
        await world.services.tree.load(REPO);
        await world.services.graphFolders.load(REPO);
        const offers = (path: string) =>
            labels(builder.entry(REPO, entry(path, "Folder"))).includes("Show on map");
        expect([offers("Pots"), offers("Pots/Old"), offers("Empty")]).toEqual([true, false, false]);
    });

    it("opens the graph page at the folder", async () => {
        const folder = builder.entry(REPO, entry("Pots", "Folder"));
        const show = items(folder).find((item) => item.label === "Show on map")!;
        show.pick!(show);
        await vi.waitFor(() => expect(get(MapRequests.shared.asked)).not.toBeNull());
        expect(world.services.tabs.activeTab()?.history.at(-1)?.kind).toBe("graph");
        expect(get(MapRequests.shared.asked)).toEqual({ repoId: REPO, folder: "Pots" });
        MapRequests.shared.done();
    });

    it("opens the whole graph, not the graph of one note", async () => {
        const narrowed = { kind: "graph" as const, repoId: REPO, path: "Pots/Clay.md" };
        await world.services.tabs.open(narrowed);
        const folder = builder.entry(REPO, entry("Pots", "Folder"));
        const show = items(folder).find((item) => item.label === "Show on map")!;
        show.pick!(show);
        await vi.waitFor(() => expect(get(MapRequests.shared.asked)).not.toBeNull());
        expect(world.services.tabs.activeTab()!.history.at(-1)).toEqual({
            kind: "graph",
            repoId: REPO,
        });
        MapRequests.shared.done();
    });

    it("adds the chosen files to the folder of the menu", async () => {
        vi.spyOn(FilePicker, "pick").mockResolvedValue([new File(["leaf"], "leaf.png")]);
        const folder = builder.entry(REPO, entry("Pots", "Folder"));
        const add = items(folder).find((item) => item.label === "Add files...")!;

        add.pick!(add);

        await vi.waitFor(async () => {
            const paths = (await world.api.listTree(REPO)).map((one) => one.path);
            expect(paths).toContain("Pots/leaf.png");
        });
        vi.restoreAllMocks();
    });

    it("lists an artifact", () => {
        expect(labels(builder.entry(REPO, entry("Pots/map.html", "Artifact")))).toEqual([
            "Open",
            "Edit code",
            "Open in a new tab",
            "Open beside",
            "Pin",
            "Open in browser",
            "Copy link",
            "Copy link for other apps",
            "Rename",
            "Move to...",
            "Open its folder",
            "Open with...",
            "Show in Explorer",
            "Delete",
        ]);
    });

    it("offers no way to open a file that Folium cannot show", () => {
        expect(labels(builder.entry(REPO, entry("Pots/box.zip", "Other")))).toEqual([
            "Pin",
            "Copy link",
            "Rename",
            "Move to...",
            "Open its folder",
            "Open with...",
            "Show in Explorer",
            "Delete",
        ]);
    });

    it("has the link for other apps directly after Copy link for each file", () => {
        const files = [
            entry("Pots/Clay.md", "Note"),
            entry("Pots/map.html", "Artifact"),
            entry("Pots/leaf.png", "Image"),
            entry("Pots/list.pdf", "Pdf"),
            entry("Pots/beds.json", "Text"),
        ];
        const phone = new MenuBuilder(new World(true).services);
        for (const menus of [builder, phone]) {
            for (const one of files) {
                const all = labels(menus.entry(REPO, one));
                expect(all[all.indexOf("Copy link") + 1], one.name).toBe(
                    "Copy link for other apps",
                );
            }
        }
    });

    it("has the link for other apps for a marked folder only", async () => {
        const offers = () =>
            labels(builder.entry(REPO, entry("Pots", "Folder"))).includes(
                "Copy link for other apps",
            );
        expect(offers()).toBe(false);
        await world.services.looks.start();
        await world.services.looks.load(REPO);
        await world.services.looks.markSet(REPO, "Pots", true);
        await vi.waitFor(() => expect(offers()).toBe(true));
    });

    it("has no link for other apps for a file that Folium cannot show", () => {
        expect(labels(builder.entry(REPO, entry("Pots/box.zip", "Other")))).not.toContain(
            "Copy link for other apps",
        );
    });

    it("has Open with... directly above the line that shows the file", () => {
        const files = [
            entry("Pots/Clay.md", "Note"),
            entry("Pots/map.html", "Artifact"),
            entry("Pots/beds.json", "Other"),
        ];
        const mac = new MenuBuilder(new World(false, true).services);
        for (const one of files) {
            const windows = labels(builder.entry(REPO, one));
            expect(windows[windows.indexOf("Show in Explorer") - 1], one.name).toBe("Open with...");
            const apple = labels(mac.entry(REPO, one));
            expect(apple[apple.indexOf("Show in Finder") - 1], one.name).toBe("Open with...");
        }
    });

    it("has no Open with... for a folder, on a phone or on Linux", () => {
        expect(labels(builder.entry(REPO, entry("Pots", "Folder")))).not.toContain("Open with...");
        const phone = new World(true);
        const linux = new World(false, false, false);
        for (const other of [phone, linux]) {
            const menus = new MenuBuilder(other.services);
            for (const one of [entry("Pots/Clay.md", "Note"), entry("Pots/beds.json", "Other")]) {
                expect(labels(menus.entry(REPO, one))).not.toContain("Open with...");
            }
        }
    });

    it("lists a repo", () => {
        expect(labels(builder.for({ kind: "repo", repoId: REPO }))).toEqual([
            "Sync now",
            "Sync history",
            "Add files...",
            "Notebook settings",
            "Show in Explorer",
            "Remove from Folium",
        ]);
    });

    it("offers no files for a repo whose folder is gone", async () => {
        const [repo] = await world.api.listRepos();
        vi.spyOn(world.api, "listRepos").mockResolvedValue([{ ...repo, missing: true }]);
        await world.services.repos.load();
        expect(labels(builder.for({ kind: "repo", repoId: REPO }))).not.toContain("Add files...");
    });

    it("one_line_in_the_menu", () => {
        const several = [
            entry("Pots/Clay.md", "Note"),
            entry("Pots", "Folder"),
            entry("Pots/map.html", "Artifact"),
            entry("Pots/leaf.png", "Image"),
        ];
        for (const one of several) {
            const move = items(builder.entry(REPO, one)).filter((item) =>
                item.label.startsWith("Move"),
            );
            expect(move).toHaveLength(1);
            expect(move[0].label).toBe("Move to...");
            expect(move[0].submenu).toBeUndefined();
            expect(move[0].disabled).toBeFalsy();

            move[0].pick!(move[0]);

            expect(get(MoveRequests.shared.open)).toEqual({ repoId: REPO, entries: [one] });
            MoveRequests.shared.close(get(MoveRequests.shared.open)!);
        }
    });

    it("lists a tab", async () => {
        await world.services.tabs.open(world.note("Pots/Clay.md"));
        const tabId = world.services.tabs.activeTab()!.id;
        expect(labels(builder.for({ kind: "tab", tabId }))).toEqual([
            "Close",
            "Close the others",
            "Open beside",
            "Pin",
            "Show in sidebar",
        ]);
    });
});
