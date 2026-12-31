import { createEvent, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { PhoneMenus } from "../../components/phone/PhoneMenus";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabDrag } from "../../components/shell/TabDrag";
import { TabState } from "../../components/shell/TabState";
import { HeadingRequests } from "../../js/app/editor/HeadingRequests";
import { LinkAt } from "../../js/app/editor/LinkAt";
import type { NoteEditorOptions } from "../../js/app/editor/NoteEditorOptions";
import { ShellHost } from "../../js/app/editor/ShellHost";
import { MenuBuilder } from "../../js/app/MenuBuilder";
import { Menu, type MenuEntry, type MenuItem } from "../../js/app/overlay/Menu";
import type { EntryKind, TreeEntry } from "../../js/bindings";
import { OpenNote } from "../editor/open";
import { FakeApi } from "../fake_api";
import { mockInvoke } from "../tauri";
import { World } from "./world";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "windows" }));

const REPO = FakeApi.REPO_ID;

const entry = (path: string, kind: EntryKind): TreeEntry => ({
    path,
    name: path.slice(path.lastIndexOf("/") + 1),
    kind,
    modified_ms: 0,
    note_count: 0,
    ignored: false,
});

const items = (menu: MenuEntry[]) => menu.filter((one): one is MenuItem => Menu.isItem(one));
const labels = (menu: MenuEntry[]) => items(menu).map((item) => item.label);
const pick = (menu: MenuEntry[], label: string) => {
    const item = items(menu).find((one) => one.label === label)!;
    item.pick!(item);
};

describe("starting and ending a split", () => {
    let world: World;
    let builder: MenuBuilder;

    const state = () => get(world.services.tabs.state);
    const pathOf = (id: string) => TabState.target(state().tabs.find((tab) => tab.id === id))?.path;
    const sides = () => {
        const { split } = state();
        return split && [pathOf(split.left), pathOf(split.right)];
    };
    const idOf = (path: string) =>
        state().tabs.find((tab) => TabState.target(tab)?.path === path)!.id;
    const open = async (...paths: string[]) => {
        for (const path of paths) {
            await world.services.tabs.open(world.note(path), { newTab: true });
        }
    };
    const tabMenu = (path: string) => builder.for({ kind: "tab", tabId: idOf(path) });
    const off = (menu: MenuEntry[], label: string) =>
        !!items(menu).find((one) => one.label === label)!.disabled;

    beforeEach(async () => {
        await World.clear();
        world = new World();
        builder = new MenuBuilder(world.services);
        for (const name of ["Beds", "Seeds", "Pots"]) {
            world.api.changeOnDisk(REPO, `${name}.md`, `Words of ${name}.`);
        }
        await world.services.tree.load(REPO);
        await world.services.repos.load();
    });

    describe("from the menu of a file", () => {
        it.each([
            ["Beds.md", "Note" as const],
            ["art/page.html", "Artifact" as const],
            ["list.txt", "Text" as const],
        ])("has Open beside after Open in a new tab for %s", (path, kind) => {
            const lines = labels(builder.entry(REPO, entry(path, kind)));
            expect(lines[lines.indexOf("Open in a new tab") + 1]).toBe("Open beside");
        });

        it("has no such line for a folder or for a file that Folium cannot show", () => {
            expect(labels(builder.entry(REPO, entry("Beds", "Folder")))).not.toContain(
                "Open beside",
            );
            expect(labels(builder.entry(REPO, entry("box.zip", "Other")))).not.toContain(
                "Open beside",
            );
        });

        it("puts the file beside the tab in use", async () => {
            await open("Beds.md");
            pick(builder.entry(REPO, entry("Seeds.md", "Note")), "Open beside");
            await waitFor(() => expect(sides()).toEqual(["Beds.md", "Seeds.md"]));
        });
    });

    describe("from the menu of a tab", () => {
        it("has Open beside, off for the only tab", async () => {
            await open("Beds.md");
            expect(off(tabMenu("Beds.md"), "Open beside")).toBe(true);
        });

        it("is off for a tab on screen, and puts another tab beside it", async () => {
            await open("Beds.md", "Seeds.md");
            expect(off(tabMenu("Seeds.md"), "Open beside")).toBe(true);
            expect(off(tabMenu("Beds.md"), "Open beside")).toBe(false);

            pick(tabMenu("Beds.md"), "Open beside");

            await waitFor(() => expect(sides()).toEqual(["Seeds.md", "Beds.md"]));
            expect(off(tabMenu("Seeds.md"), "Open beside")).toBe(true);
            expect(off(tabMenu("Beds.md"), "Open beside")).toBe(true);
        });

        it("is off for a second tab of the file in use, as long as there is no split", async () => {
            await open("Beds.md");
            await world.services.tabs.open(world.note("Beds.md"), { copy: true, newTab: true });
            const [first] = state().tabs;
            expect(state().activeId).not.toBe(first.id);

            expect(off(builder.for({ kind: "tab", tabId: first.id }), "Open beside")).toBe(true);
        });

        it("has End split only for a tab on screen during a split", async () => {
            await open("Pots.md", "Beds.md");
            expect(labels(tabMenu("Beds.md"))).not.toContain("End split");
            await world.services.tabs.beside(world.note("Seeds.md"));

            expect(labels(tabMenu("Beds.md"))).toContain("End split");
            expect(labels(tabMenu("Seeds.md"))).toContain("End split");
            expect(labels(tabMenu("Pots.md"))).not.toContain("End split");

            pick(tabMenu("Beds.md"), "End split");

            await waitFor(() => expect(sides()).toBeNull());
            expect(state().tabs).toHaveLength(3);
        });
    });

    it("has none of these lines in the menus of a phone", async () => {
        await open("Pots.md", "Beds.md");
        await world.services.tabs.beside(world.note("Seeds.md"));
        const lines = [
            ...labels(PhoneMenus.trim(tabMenu("Beds.md"))),
            ...labels(new PhoneMenus(world.services).entry(REPO, entry("Pots.md", "Note"))),
        ];
        expect(lines).not.toContain("Open beside");
        expect(lines).not.toContain("End split");
    });

    describe("from the menu of a link", () => {
        afterEach(() => OpenNote.closeAll());

        const openNote = async (text: string, options: Partial<NoteEditorOptions> = {}) => {
            const note = await OpenNote.with(text, { ...options }, world.api);
            const menu = () => {
                const link = LinkAt.find(note.editor.view.state, 6)!;
                return note.editor.menu!.linkEntries(note.editor.view, link);
            };
            return { note, menu };
        };

        it("has Open beside after Open in new tab, and puts the note beside", async () => {
            await world.services.tabs.open(world.note(OpenNote.PATH));
            const host = new ShellHost(
                world.api,
                REPO,
                world.services.tabs,
                new HeadingRequests(),
                world.services.tree,
                world.services.arrivals,
            );
            const { menu } = await openNote("See [[Seeds]] today.", { host });

            await waitFor(() => {
                const lines = labels(menu());
                expect(lines[lines.indexOf("Open in new tab") + 1]).toBe("Open beside");
            });
            pick(menu(), "Open beside");

            await waitFor(() => expect(sides()).toEqual([OpenNote.PATH, "Seeds.md"]));
        });

        it.each([
            ["a note that is not there", "See [[Old plan]] today."],
            ["a web address", "See [site](https://example.org) today."],
            ["a heading of this note", "See [[#Beds]] today."],
        ])("has no Open beside for %s", async (_name, text) => {
            const { menu } = await openNote(text);
            // The answer for the link is on its way until here.
            await waitFor(() => expect(labels(menu())).not.toContain("Open beside"));
            expect(labels(menu())).toContain("Open in new tab");
        });

        // The answer of the link comes only after the line was picked.
        it("starts no other program for a file that Folium cannot show", async () => {
            world.api.changeOnDisk(REPO, "box.zip", "x");
            await world.services.tree.load(REPO);
            const host = new ShellHost(
                world.api,
                REPO,
                world.services.tabs,
                new HeadingRequests(),
                world.services.tree,
                world.services.arrivals,
            );
            const resolve = world.api.resolveLink.bind(world.api);
            let answer = () => {};
            const held = new Promise<void>((done) => (answer = done));
            vi.spyOn(world.api, "resolveLink").mockImplementation(async (...asked) => {
                await held;
                return resolve(...asked);
            });
            const outside = vi.spyOn(world.api, "openExternal");
            const { menu } = await openNote("See [[box.zip]] today.", { host });

            pick(menu(), "Open beside");
            answer();
            await waitFor(() => expect(labels(menu())).not.toContain("Open beside"));

            expect(outside).not.toHaveBeenCalled();
            expect(sides()).toBeNull();
        });

        it("has no Open beside in a window of the size of a phone", async () => {
            const { menu } = await openNote("See [[Seeds]] today.", { atOnce: () => true });
            expect(labels(menu())).not.toContain("Open beside");
        });
    });

    describe("in the window", () => {
        // The width of the window and of the page area, which happy-dom does not have.
        let windowWidth = 1400;
        let room = 1008;

        beforeEach(() => {
            mockInvoke({
                artifact_access: () => ({ url: "about:blank", external: false, restart: false }),
                artifact_storage_all: () => ({}),
            });
            windowWidth = 1400;
            room = 1008;
            vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
                this: HTMLElement,
            ) {
                return this.classList.contains("content") ? room : windowWidth;
            });
        });
        afterEach(() => {
            TabDrag.shared.end();
            vi.restoreAllMocks();
        });

        const transfer = () => {
            const data = new Map<string, string>();
            return {
                get types() {
                    return [...data.keys()];
                },
                setData: (type: string, value: string) => data.set(type, value),
                getData: (type: string) => data.get(type) ?? "",
            };
        };
        // Not the tabs of the side panel of a note.
        const tabs = () =>
            screen.queryAllByRole("tab").filter((tab) => !tab.closest('[role="tablist"]'));
        const tab = (name: string) => tabs().find((one) => one.textContent!.includes(name))!;
        const slot = (name: string) => tab(name).closest<HTMLElement>(".slot")!;
        const area = () => screen.queryByTestId("split-drop");
        const dotted = () => screen.queryByTestId("split-drop-side");

        // Beds, Seeds and Pots, with Pots in use.
        const show = async () => {
            render(AppShell, { props: { services: world.services } });
            await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
            await open("Beds.md", "Seeds.md", "Pots.md");
            await waitFor(() => expect(tabs()).toHaveLength(3));
        };

        const drag = async (name: string) => {
            const dataTransfer = transfer();
            await fireEvent.dragStart(slot(name), { dataTransfer });
            return dataTransfer;
        };

        // The page area is 1000 wide. False when the place takes the drop.
        const at = async (
            kind: "dragOver" | "drop",
            clientX: number,
            dataTransfer: ReturnType<typeof transfer>,
        ) => {
            const place = area()!;
            place.getBoundingClientRect = () => ({ left: 100, width: 1000 }) as DOMRect;
            const event = createEvent[kind](place, { dataTransfer });
            Object.defineProperty(event, "clientX", { value: clientX });
            return fireEvent(place, event);
        };

        it("has a drop area only while a tab is dragged", async () => {
            await show();
            expect(area()).toBeNull();
            await drag("Beds");
            expect(area()).not.toBeNull();
            expect(dotted()).toBeNull();

            await fireEvent.dragEnd(slot("Beds"));

            expect(area()).toBeNull();
        });

        it.each([
            ["left", 349, ["Beds.md", "Pots.md"]],
            ["right", 851, ["Pots.md", "Beds.md"]],
        ])("puts a tab of the %s quarter on that side", async (side, x, expected) => {
            await show();
            const dataTransfer = await drag("Beds");

            expect(await at("dragOver", x, dataTransfer)).toBe(false);
            expect(dotted()).toHaveClass(side);
            await at("drop", x, dataTransfer);

            await waitFor(() => expect(sides()).toEqual(expected));
            expect(area()).toBeNull();
        });

        it("does nothing for a drop in the middle", async () => {
            await show();
            const dataTransfer = await drag("Beds");
            await at("dragOver", 349, dataTransfer);

            expect(await at("dragOver", 351, dataTransfer)).toBe(true);
            expect(dotted()).toBeNull();
            await at("drop", 849, dataTransfer);
            await world.services.tabs.saved();

            expect(sides()).toBeNull();
        });

        it("changes the sides when the tab in use is dropped on the other side", async () => {
            await show();
            await world.services.tabs.besideTab(idOf("Beds.md"), "right");
            await waitFor(() => expect(sides()).toEqual(["Pots.md", "Beds.md"]));
            const dataTransfer = await drag("Beds");

            await at("dragOver", 200, dataTransfer);
            await at("drop", 200, dataTransfer);

            await waitFor(() => expect(sides()).toEqual(["Beds.md", "Pots.md"]));
        });

        it("puts the tab in use on a side, with the tab before it beside", async () => {
            await show();
            const dataTransfer = await drag("Pots");

            await at("dragOver", 200, dataTransfer);
            expect(dotted()).toHaveTextContent("Open on the left");
            await at("drop", 200, dataTransfer);

            await waitFor(() => expect(sides()).toEqual(["Pots.md", "Seeds.md"]));
        });

        it("names the right side under a tab that is there", async () => {
            await show();
            const dataTransfer = await drag("Beds");

            await at("dragOver", 900, dataTransfer);

            expect(dotted()).toHaveTextContent("Open on the right");
        });

        const copyOfPots = async () => {
            await world.services.tabs.open(world.note("Pots.md"), { copy: true, newTab: true });
            await waitFor(() => expect(tabs()).toHaveLength(4));
            return state().tabs.find((one) => TabState.target(one)?.path === "Pots.md")!.id;
        };
        const slotOf = (id: string) => document.getElementById(id)!.closest<HTMLElement>(".slot")!;

        it("puts a second tab of the file in use on a side", async () => {
            await show();
            const first = await copyOfPots();
            const dataTransfer = transfer();
            await fireEvent.dragStart(slotOf(first), { dataTransfer });

            await at("dragOver", 1000, dataTransfer);
            await at("drop", 1000, dataTransfer);

            await waitFor(() => expect(sides()).toEqual(["Seeds.md", "Pots.md"]));
            expect(state().split!.right).toBe(first);
        });

        it("changes the sides when a second tab of the file in use is dropped", async () => {
            await show();
            const first = await copyOfPots();
            await world.services.tabs.besideTab(idOf("Beds.md"), "right");
            await world.services.tabs.select(state().split!.left);
            await waitFor(() => expect(sides()).toEqual(["Pots.md", "Beds.md"]));
            const dataTransfer = transfer();
            await fireEvent.dragStart(slotOf(first), { dataTransfer });

            await at("dragOver", 1000, dataTransfer);
            await at("drop", 1000, dataTransfer);

            await waitFor(() => expect(sides()).toEqual(["Beds.md", "Pots.md"]));
        });

        it("takes no drag but that of a tab", async () => {
            await show();
            await drag("Beds");
            const other = transfer();
            other.setData("text/plain", "Peas");

            expect(await at("dragOver", 200, other)).toBe(true);
            expect(dotted()).toBeNull();
        });

        it("has no drop area after a drop on another tab", async () => {
            await show();
            const dataTransfer = await drag("Beds");

            await fireEvent.drop(slot("Seeds"), { dataTransfer });

            expect(area()).toBeNull();
        });

        it("has no drop area after the dragged tab is closed", async () => {
            await show();
            await drag("Beds");

            await world.services.tabs.close(idOf("Beds.md"));

            await waitFor(() => expect(area()).toBeNull());
        });

        it.each([
            ["a desktop", 1400, true],
            ["a phone", 400, false],
        ])("offers Open beside for a search result on %s: %s", async (_name, width, offered) => {
            windowWidth = width;
            render(AppShell, { props: { services: world.services } });
            await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
            world.services.search();
            const field = await screen.findByPlaceholderText("Search notes and artifacts");
            await fireEvent.input(field, { target: { value: "Seeds" } });
            const [found] = await screen.findAllByRole("option");

            await fireEvent.contextMenu(found);

            await screen.findByRole("menuitem", { name: "Rename" });
            expect(!!screen.queryByRole("menuitem", { name: "Open beside" })).toBe(offered);
        });

        it("has no drop area without room for two sides", async () => {
            room = 700;
            await show();
            await drag("Beds");
            expect(area()).toBeNull();
        });

        it("has no drop area in a window of the size of a phone", async () => {
            windowWidth = 400;
            render(AppShell, { props: { services: world.services } });
            await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
            await open("Beds.md", "Seeds.md");
            TabDrag.shared.start(idOf("Beds.md"));
            await new Promise((done) => setTimeout(done));
            expect(area()).toBeNull();
        });

        it("still moves a tab that is dropped on another tab", async () => {
            await show();
            const dataTransfer = await drag("Pots");

            await fireEvent.dragOver(slot("Beds"), { dataTransfer });
            await fireEvent.drop(slot("Beds"), { dataTransfer });

            await waitFor(() => expect(tabs()[0]).toHaveTextContent("Pots"));
            expect(sides()).toBeNull();
        });

        describe("a file of the list", () => {
            const row = (path: string) =>
                document.querySelector<HTMLElement>(`[role="treeitem"][data-path="${path}"]`)!;
            const strip = (side: string) => screen.queryByTestId(`split-strip-${side}`);
            const label = () => screen.queryByTestId("drag-label");

            const rows = async () => {
                world.api.changeOnDisk(REPO, "Shed/Rake.md", "Words of Rake.");
                world.api.changeOnDisk(REPO, "box.zip", "x");
                await world.services.tree.load(REPO);
                await show();
                await waitFor(() => expect(row("Seeds.md")).not.toBeNull());
                world.services.tree.others.toggle(REPO, "");
                await waitFor(() => expect(row("box.zip")).not.toBeNull());
            };

            // The drag starts, and the pointer moves a little on its row.
            const lift = async (path: string) => {
                const dataTransfer = transfer();
                await fireEvent.dragStart(row(path), { dataTransfer });
                await fireEvent.dragOver(row(path), { dataTransfer });
                return dataTransfer;
            };

            // The page area is `width` wide from 100. False when the edge takes the event.
            const edge = async (
                kind: "dragOver" | "drop",
                side: "left" | "right",
                clientX: number,
                dataTransfer: ReturnType<typeof transfer>,
                width = 1000,
            ) => {
                area()!.getBoundingClientRect = () => ({ left: 100, width }) as DOMRect;
                const event = createEvent[kind](strip(side)!, { dataTransfer });
                Object.defineProperty(event, "clientX", { value: clientX });
                return fireEvent(strip(side)!, event);
            };

            const gone = async () => {
                await waitFor(() => expect(area()).toBeNull());
                expect(dotted()).toBeNull();
            };

            it.each([
                ["left", 224, ["Beds.md", "Pots.md"]],
                ["right", 976, ["Pots.md", "Beds.md"]],
            ] as const)("opens on the %s side from the outer eighth", async (side, x, expected) => {
                await rows();
                const dataTransfer = await lift("Beds.md");

                expect(await edge("dragOver", side, x, dataTransfer)).toBe(false);
                expect(dotted()).toHaveClass(side);
                expect(dotted()).toHaveTextContent(`Open on the ${side}`);
                await edge("drop", side, x, dataTransfer);

                await waitFor(() => expect(sides()).toEqual(expected));
                expect(state().tabs).toHaveLength(3);
                await gone();
            });

            it("takes nothing further in than the edge", async () => {
                await rows();
                const dataTransfer = await lift("Beds.md");

                expect(await edge("dragOver", "left", 226, dataTransfer)).toBe(true);
                expect(dotted()).toBeNull();
                await edge("drop", "left", 226, dataTransfer);
                await world.services.tabs.saved();

                expect(sides()).toBeNull();
            });

            it("has an edge of 72 px in a narrow page", async () => {
                await rows();
                const dataTransfer = await lift("Beds.md");

                await edge("dragOver", "left", 171, dataTransfer, 400);
                expect(dotted()).toHaveClass("left");
                await edge("dragOver", "left", 173, dataTransfer, 400);
                expect(dotted()).toBeNull();
            });

            it("does for the file in use what a drag of its tab does", async () => {
                await rows();
                const dataTransfer = await lift("Pots.md");

                await edge("dragOver", "right", 1090, dataTransfer);
                await edge("drop", "right", 1090, dataTransfer);

                await waitFor(() => expect(sides()).toEqual(["Seeds.md", "Pots.md"]));
                expect(state().tabs).toHaveLength(3);
            });

            it.each([
                ["closes a list that lies over the page", 820, 796, false],
                ["leaves a list that stands beside the page", 1400, 1008, true],
            ])("%s after a drop on an edge", async (_name, width, page, stays) => {
                windowWidth = width;
                room = page;
                await world.services.tree.load(REPO);
                render(AppShell, { props: { services: world.services } });
                await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
                await open("Beds.md", "Seeds.md", "Pots.md");
                if (width < 900) {
                    await fireEvent.click(screen.getByRole("button", { name: "Sidebar" }));
                }
                await waitFor(() => expect(row("Beds.md")).not.toBeNull());
                const dataTransfer = await lift("Beds.md");

                await edge("dragOver", "right", 1090, dataTransfer);
                await edge("drop", "right", 1090, dataTransfer);

                await waitFor(() => expect(sides()).toEqual(["Pots.md", "Beds.md"]));
                await waitFor(() => expect(row("Beds.md") !== null).toBe(stays));
            });

            it("opens a file with no tab beside the one in use", async () => {
                await rows();
                await world.services.tabs.close(idOf("Beds.md"));
                const dataTransfer = await lift("Beds.md");

                await edge("dragOver", "left", 101, dataTransfer);
                await edge("drop", "left", 101, dataTransfer);

                await waitFor(() => expect(sides()).toEqual(["Beds.md", "Pots.md"]));
            });

            it("names no folder while the file is over an edge", async () => {
                await rows();
                const dataTransfer = await lift("Beds.md");
                await fireEvent.dragOver(row("Shed"), { dataTransfer });
                expect(label()).toHaveTextContent("to Shed");

                await edge("dragOver", "right", 1090, dataTransfer);

                expect(label()).not.toHaveTextContent("to ");
                await edge("drop", "right", 1090, dataTransfer);
                await world.services.tabs.saved();
                expect((await world.api.listTree(REPO)).map((one) => one.path)).toContain(
                    "Beds.md",
                );
            });

            it("still puts a link into the note from a drop in the middle", async () => {
                // happy-dom has no layout to find a place in.
                vi.spyOn(EditorView.prototype, "posAtCoords").mockReturnValue(0);
                await rows();
                await screen.findByText("Words of Pots.");
                const dataTransfer = await lift("Seeds.md");
                expect(area()).not.toBeNull();
                const text = document.querySelector(".screen:not([hidden]) .cm-content")!;

                await fireEvent.dragOver(text, { dataTransfer });
                await fireEvent.drop(text, { dataTransfer });

                await waitFor(() => expect(text.textContent).toContain("Seeds"));
                expect(sides()).toBeNull();
            });

            it.each(["Shed", "box.zip"])("has no edge for %s", async (path) => {
                await rows();
                await lift(path);
                expect(label()).not.toBeNull();
                expect(area()).toBeNull();
            });

            it("has no edge for several picked rows", async () => {
                await rows();
                await fireEvent.click(row("Beds.md"), { detail: 1, ctrlKey: true });
                await fireEvent.click(row("Seeds.md"), { detail: 1, ctrlKey: true });

                await lift("Seeds.md");

                expect(label()).toHaveTextContent("2 items");
                expect(area()).toBeNull();
            });

            it("has no edge after the drag ends by Escape, and the next drag works", async () => {
                await rows();
                const first = await lift("Beds.md");
                await edge("dragOver", "right", 1090, first);
                await fireEvent.dragEnd(row("Beds.md"), { dataTransfer: first });
                await gone();

                const next = await lift("Beds.md");
                await edge("dragOver", "right", 1090, next);
                await edge("drop", "right", 1090, next);

                await waitFor(() => expect(sides()).toEqual(["Pots.md", "Beds.md"]));
            });
        });

        it("says in a tab on which side it is", async () => {
            await show();
            expect(tab("Beds")).not.toHaveTextContent("side");
            await world.services.tabs.besideTab(idOf("Beds.md"), "left");

            await waitFor(() => expect(tab("Beds")).toHaveTextContent("left side"));
            expect(tab("Pots")).toHaveTextContent("right side");
            expect(tab("Seeds")).not.toHaveTextContent("side");

            await world.services.tabs.endSplit();
            await waitFor(() => expect(tab("Beds")).not.toHaveTextContent("side"));
        });
    });
});
