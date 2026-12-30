import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import PickerList from "../../components/editor/PickerList.svelte";
import OverlayHost from "../../components/overlay/OverlayHost.svelte";
import { PhoneShell } from "../../components/phone/PhoneShell";
import type { PickerState } from "../../js/app/editor/PickerState";
import type { Overlays } from "../../js/app/overlay/Overlays";
import type { SearchRequest, SearchResponse } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import BarHarness from "../phone/BarHarness.svelte";
import FormatHarness from "../phone/FormatHarness.svelte";
import { World } from "../shell/world";
import { OpenNote } from "./open";
import { Table } from "./table_page";

const REPO = FakeApi.REPO_ID;

function garden(): FakeApi {
    const api = new FakeApi();
    api.changeOnDisk(REPO, "Plants/Beds/Thyme.md", "A low herb.");
    api.changeOnDisk(REPO, "Plants/Beds/Thyme from seed.md", "Sow it thin.");
    api.changeOnDisk(REPO, "Plants/Beds/Herb corner.md", "Cut the thyme back.");
    return api;
}

async function open(
    api: FakeApi,
    typed: string,
    oneverything?: (query: string) => void,
): Promise<{ note: OpenNote; state: () => PickerState | null }> {
    let state: PickerState | null = null;
    const picker = (next: PickerState | null) => (state = next);
    const note = await OpenNote.with("go ", { picker, oneverything }, api);
    note.select(3);
    note.type(typed);
    return { note, state: () => state };
}

// Waits for the list of the typed words.
async function listed(state: () => PickerState | null, query: string): Promise<PickerState> {
    await vi.waitFor(() => expect(state()?.query).toBe(query));
    return state()!;
}

// Holds every answer back until the test gives it.
function held(api: FakeApi): { asked: SearchRequest[]; answer: () => Promise<void> } {
    const real = api.search.bind(api);
    const asked: SearchRequest[] = [];
    const waiting: (() => Promise<void>)[] = [];
    api.search = (request) => {
        asked.push(request);
        return new Promise<SearchResponse>((resolve) => {
            waiting.push(async () => resolve(await real(request)));
        });
    };
    const answer = async () => {
        await waiting.shift()!();
        await new Promise((done) => setTimeout(done));
    };
    return { asked, answer };
}

describe("the list at the cursor", () => {
    it("asks the search for the notes and artifacts of the notebook", async () => {
        const api = garden();
        const search = vi.spyOn(api, "search");
        const { state } = await open(api, "[[beds thy");
        await listed(state, "beds thy");
        expect(search).toHaveBeenLastCalledWith({
            query: "beds thy",
            repo_ids: [REPO],
            folder: null,
            kinds: ["Note", "Artifact"],
            fields: ["Title", "Folder", "Text"],
            from_path: OpenNote.PATH,
            limit: 8,
            moving: [],
        });
    });

    it("finds words in any order, and says the folder or that they are in the text", async () => {
        const { state } = await open(garden(), "[[beds thy", () => {});
        const list = await listed(state, "beds thy");
        render(PickerList, { state: list, folder: "", everything: true, onpick: () => {} });

        const rows = screen.getAllByRole("option");
        expect(rows.map((row) => row.textContent?.replace(/\s+/g, " ").trim())).toEqual([
            "Thyme from seed Plants / Beds",
            "Thyme Plants / Beds",
            "Herb corner in the text",
            "New note “beds thy”",
            "Search everything 3 found",
        ]);
        expect(screen.queryByText("Notes")).toBeNull();
    });

    it("says the folder, the text and the count to a screen reader", async () => {
        const { state } = await open(garden(), "[[beds thy", () => {});
        const list = await listed(state, "beds thy");
        render(PickerList, {
            state: list,
            folder: "Plants/Beds",
            everything: true,
            onpick: () => {},
        });

        const rows = screen.getAllByRole("option").map((row) => row.getAttribute("aria-label"));
        expect(rows).toEqual([
            "Thyme from seed, in Plants, Beds",
            "Thyme, in Plants, Beds",
            "Herb corner, in the text",
            "New note “beds thy”, in Plants, Beds",
            "Search everything, 3 found",
        ]);
    });

    it("shows the newest files and no new note before a word is typed", async () => {
        const { state } = await open(garden(), "[[", () => {});
        const list = await listed(state, "");
        render(PickerList, { state: list, folder: "", everything: true, onpick: () => {} });

        const rows = screen.getAllByRole("option").map((row) => row.getAttribute("aria-label"));
        expect(rows).toHaveLength(9);
        expect(rows[0]).toBe("Herb corner, in Plants, Beds");
        expect(rows[8]).toBe("Search everything");
    });

    it("Enter writes the link that the search gave", async () => {
        const api = garden();
        const real = api.search.bind(api);
        api.search = async (request) => {
            const answer = await real(request);
            return { ...answer, hits: [{ ...answer.hits[0], insert: "[[Beds/Thyme]]" }] };
        };
        const { note, state } = await open(api, "[[thyme");
        await listed(state, "thyme");
        note.key("Enter");
        expect(note.text()).toBe("go [[Beds/Thyme]]");
        expect(state()).toBeNull();
    });

    it("Down and Up go round the hits, the new note and the whole search", async () => {
        const { note, state } = await open(garden(), "[[beds thy", () => {});
        await listed(state, "beds thy");
        note.key("ArrowUp");
        expect(state()?.selected).toBe(4);
        note.key("ArrowDown");
        expect(state()?.selected).toBe(0);
        note.key("ArrowDown");
        note.key("Enter");
        expect(note.text()).toBe("go [[Thyme]]");
    });

    it("has no row for the whole search when nothing opens it", async () => {
        const { note, state } = await open(garden(), "[[beds thy");
        const list = await listed(state, "beds thy");
        render(PickerList, { state: list, folder: "", onpick: () => {} });
        expect(screen.queryByText("Search everything")).toBeNull();

        note.key("ArrowUp");
        expect(state()?.selected).toBe(3);
    });

    it("gives the typed words to the whole search, and leaves the text", async () => {
        const everything = vi.fn();
        const { note, state } = await open(garden(), "[[beds thy", everything);
        await listed(state, "beds thy");
        note.key("ArrowUp");
        note.key("Enter");
        expect(everything).toHaveBeenCalledExactlyOnceWith("beds thy");
        expect(state()).toBeNull();
        expect(note.text()).toBe("go [[beds thy");
    });

    it("selects the new note when nothing is found", async () => {
        const { note, state } = await open(garden(), "[[trellis", () => {});
        const list = await listed(state, "trellis");
        expect(list.hits).toEqual([]);
        note.key("Enter");
        await vi.waitFor(() => expect(note.text()).toBe("go [[trellis]]"));
    });

    it("stays closed after Escape for that link", async () => {
        const { note, state } = await open(garden(), "[[thy");
        await listed(state, "thy");
        note.key("Escape");
        note.type("m");
        await new Promise((done) => setTimeout(done));
        expect(state()).toBeNull();
    });

    it("comes back at the same place after a note was made from it", async () => {
        const { note, state } = await open(garden(), "[[Saffron");
        await listed(state, "Saffron");
        note.key("Enter", { ctrlKey: true });
        await vi.waitFor(() => expect(note.text()).toBe("go [[Saffron]]"));
        note.editor.view.dispatch({
            changes: { from: 3, to: note.text().length },
            selection: { anchor: 3 },
        });
        note.type("[[thy");
        await listed(state, "thy");
    });

    it("puts a title of typed words only before a longer one", async () => {
        const { state } = await open(garden(), "[[thyme beds");
        const { hits } = await listed(state, "thyme beds");
        expect(hits.map((hit) => hit.title).slice(0, 2)).toEqual(["Thyme", "Thyme from seed"]);
    });

    it("offers no file for a link with other words or with a heading", async () => {
        const api = garden();
        const search = vi.spyOn(api, "search");
        const { note, state } = await open(api, "[[Thyme|the herb", () => {});
        expect((await listed(state, "Thyme|the herb")).hits).toEqual([]);
        note.type("#top");
        expect((await listed(state, "Thyme|the herb#top")).hits).toEqual([]);
        expect(search).not.toHaveBeenCalled();
    });
});

describe("the list and the right-click menu", () => {
    afterEach(async () => {
        vi.restoreAllMocks();
        await OpenNote.closeAll();
    });

    // A right click at the end of the text, where the list is open.
    async function rightClick(api: FakeApi, typed: string) {
        let state: PickerState | null = null;
        const picker = (next: PickerState | null) => (state = next);
        const menu = vi.fn(() => 1);
        const overlays = { contextMenu: { open: menu } } as unknown as Overlays;
        const note = await OpenNote.with("go ", { picker, overlays }, api);
        note.select(3);
        note.type(typed);
        vi.spyOn(EditorView.prototype, "posAtCoords").mockReturnValue(note.text().length);
        const click = () => fireEvent.contextMenu(note.editor.view.contentDOM);
        return { note, menu, click, state: () => state };
    }

    it("opens the menu and no list, and the next letter opens the list again", async () => {
        const { note, menu, click, state } = await rightClick(garden(), "[[thy");
        await listed(state, "thy");

        await click();
        await new Promise((done) => setTimeout(done));

        expect(menu).toHaveBeenCalledOnce();
        expect(state()).toBeNull();

        note.type("m");
        await listed(state, "thym");
    });

    it("stays away when the answer arrives after the menu opened", async () => {
        const api = garden();
        const slow = held(api);
        const { click, state } = await rightClick(api, "[[thy");

        await click();
        await slow.answer();

        expect(state()).toBeNull();
    });
});

describe("the list while the search answers", () => {
    it("asks one question at a time, only for the newest words, and drops the late answer", async () => {
        const api = garden();
        const slow = held(api);
        const { note, state } = await open(api, "[[t");
        note.type("h");
        note.type("y");
        expect(slow.asked.map((request) => request.query)).toEqual(["t"]);

        await slow.answer();
        expect(state()).toBeNull();
        expect(slow.asked.map((request) => request.query)).toEqual(["t", "thy"]);

        await slow.answer();
        expect(state()?.query).toBe("thy");
    });

    it("writes no hit of older words", async () => {
        const api = garden();
        const slow = held(api);
        const { note, state } = await open(api, "[[thy");
        await slow.answer();
        note.type("me from");

        expect(state()?.query).toBe("thy");
        note.key("Enter");
        expect(note.text()).toBe("go [[thyme from");

        await slow.answer();
        note.key("Enter");
        expect(note.text()).toBe("go [[Thyme from seed]]");
    });

    it("makes the new note with the words as they are now", async () => {
        const api = garden();
        const slow = held(api);
        const { note } = await open(api, "[[com");
        await slow.answer();
        note.type("post");
        note.key("Enter", { ctrlKey: true });
        await vi.waitFor(() => expect(note.text()).toBe("go [[compost]]"));
    });

    it("does not come back when an answer arrives after Escape", async () => {
        const api = garden();
        const slow = held(api);
        const { note, state } = await open(api, "[[thy");
        await slow.answer();
        note.type("m");
        note.key("Escape");
        await slow.answer();
        expect(state()).toBeNull();
    });

    it("asks again after a failure, also when the log does not take it", async () => {
        const api = garden();
        const real = api.search.bind(api);
        api.search = async () => {
            api.search = real;
            throw "no index";
        };
        vi.mocked(warn).mockRejectedValueOnce("no log");
        const { note, state } = await open(api, "[[thy");
        await listed(state, "thy");

        note.type("me");

        expect((await listed(state, "thyme")).hits).not.toEqual([]);
    });

    it("shows nothing of a late answer after the editor closed", async () => {
        const api = garden();
        const slow = held(api);
        const { note, state } = await open(api, "[[thy");
        await slow.answer();
        note.type("m");

        await note.editor.destroy();
        expect(state()).toBeNull();
        await slow.answer();

        expect(state()).toBeNull();
    });

    it("keeps the new note when the search fails, and logs no words", async () => {
        const api = garden();
        api.search = async () => {
            throw "no index for thyme";
        };
        const { note, state } = await open(api, "[[thyme");
        const list = await listed(state, "thyme");
        expect(list.hits).toEqual([]);
        expect(warn).toHaveBeenCalledExactlyOnceWith("a search for a link failed", {
            repo_id: REPO,
        });
        note.key("Enter");
        await vi.waitFor(() => expect(note.text()).toBe("go [[thyme]]"));
    });
});

describe("the names in the list", () => {
    it("show a page without its ending, and write the link with it", async () => {
        const api = garden();
        api.changeOnDisk(REPO, "Plants/Beds/Bed map.html", "<p>map</p>");
        const { note, state } = await open(api, "[[bed map");
        const list = await listed(state, "bed map");
        render(PickerList, { state: list, folder: "", onpick: () => {} });
        expect(screen.getAllByRole("option")[0].textContent).not.toContain(".html");
        note.key("Enter");
        expect(note.text()).toBe("go [[Bed map.html]]");
    });
});

describe("Tab in the list", () => {
    it("opens the whole search with the typed words, and leaves the text", async () => {
        const everything = vi.fn();
        const { note, state } = await open(garden(), "[[beds thy", everything);
        await listed(state, "beds thy");
        note.key("Tab");
        expect(everything).toHaveBeenCalledExactlyOnceWith("beds thy");
        expect(state()).toBeNull();
        expect(note.text()).toBe("go [[beds thy");
    });

    it("takes the words as they are now, also before their answer", async () => {
        const api = garden();
        const slow = held(api);
        const everything = vi.fn();
        const { note } = await open(api, "[[thy", everything);
        await slow.answer();
        note.type("me");
        note.key("Tab");
        expect(everything).toHaveBeenCalledExactlyOnceWith("thyme");
        expect(note.text()).toBe("go [[thyme");
    });

    it("does what it did when no list is open", async () => {
        const everything = vi.fn();
        const note = await OpenNote.with("- a\n- b", { oneverything: everything }, garden());
        note.select(7);
        note.key("Tab");
        expect(note.text()).toBe("- a\n  - b");
        expect(everything).not.toHaveBeenCalled();
    });

    it("does what it did after the list was closed", async () => {
        const everything = vi.fn();
        const { note, state } = await open(garden(), "[[thy", everything);
        await listed(state, "thy");
        note.key("Escape");
        note.key("Tab");
        expect(note.text()).toBe("  go [[thy");
        expect(everything).not.toHaveBeenCalled();
    });

    it("does what it did where nothing opens the whole search", async () => {
        const { note, state } = await open(garden(), "[[thy");
        await listed(state, "thy");
        note.key("Tab");
        expect(note.text()).toBe("  go [[thy");
    });

    it("is named at the foot of the list, where it does something", async () => {
        const { state } = await open(garden(), "[[thy", () => {});
        const list = await listed(state, "thy");
        const shown = render(PickerList, {
            state: list,
            folder: "",
            everything: true,
            onpick: () => {},
        });
        expect(screen.getByText("Tab to search everything")).toBeInTheDocument();
        await shown.rerender({ state: list, folder: "", everything: false, onpick: () => {} });
        expect(screen.queryByText("Tab to search everything")).toBeNull();
    });
});

describe("[[ on a phone", () => {
    afterEach(() => vi.restoreAllMocks());

    const content = () => document.querySelector<HTMLElement>(".cm-content")!;
    const view = () => EditorView.findFromDOM(content())!;
    const written = () => view().state.doc.toString();
    const dialog = () => screen.queryByRole("dialog", { name: "Search" });
    const field = () => document.querySelector<HTMLInputElement>('[aria-label="Search"] input')!;
    let phone: PhoneShell;

    async function ready(
        note: string,
        place = note.length,
        harness: typeof BarHarness = BarHarness,
    ): Promise<void> {
        await OpenNote.closeAll();
        await World.clear();
        const world = new World();
        world.api.changeOnDisk(REPO, "Plants/Beds/Water plan.md", note);
        world.api.changeOnDisk(REPO, "Plants/Beds/Thyme.md", "A low herb.");
        await world.services.repos.start();
        await world.services.tree.load(REPO);
        phone = new PhoneShell(world.services);
        phone.narrow = true;
        render(OverlayHost, { props: { overlays: world.services.overlays } });
        render(harness, {
            props: {
                services: world.services,
                phone,
                repoId: REPO,
                path: "Plants/Beds/Water plan.md",
            },
        });
        await waitFor(() => expect(content()).not.toBeNull());
        view().dispatch({ selection: { anchor: place }, userEvent: "select.pointer" });
    }

    // As the keyboard does it, at the cursor. `back` puts the cursor before what was closed.
    function type(insert: string, back = 0, userEvent = "input.type"): void {
        const { from } = view().state.selection.main;
        view().dispatch({
            changes: { from, insert },
            selection: { anchor: from + insert.length - back },
            userEvent,
        });
    }

    const rest = () => new Promise((done) => setTimeout(done));
    const list = () => screen.queryByRole("listbox", { name: "Link to a note" });

    async function opened(): Promise<void> {
        await screen.findByRole("dialog", { name: "Search" });
        expect(list()).toBeNull();
        expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
        expect(field().value).toBe("");
    }

    async function takeThyme(): Promise<void> {
        await fireEvent.input(field(), { target: { value: "thyme" } });
        await fireEvent.click(await screen.findByRole("option", { name: /^Thyme/ }));
        await waitFor(() => expect(dialog()).toBeNull());
    }

    it("opens the picker at the second bracket, and a choice leaves one link", async () => {
        await ready("See ");
        type("[");
        await rest();
        expect(dialog()).toBeNull();
        type("[");
        expect(list()).toBeNull();
        await opened();
        await takeThyme();
        expect(written()).toBe("See [[Thyme]]");
    });

    it("leaves no bracket when the keyboard closed them", async () => {
        await ready("See ");
        type("[]", 1);
        type("[]", 1);
        expect(written()).toBe("See [[]]");
        await opened();
        await takeThyme();
        expect(written()).toBe("See [[Thyme]]");
    });

    it("opens for a keyboard that composes, or sends both brackets as one text", async () => {
        await ready("See ");
        type("[[", 0, "input.type.compose");
        await opened();
        await takeThyme();
        expect(written()).toBe("See [[Thyme]]");
        type(" [[]]", 2, "input.type.compose");
        await opened();
        await takeThyme();
        expect(written()).toBe("See [[Thyme]] [[Thyme]]");
    });

    it("stays away after Back, and opens for the next [[", async () => {
        await ready("See ");
        type("[[");
        await opened();
        phone.back();
        await waitFor(() => expect(dialog()).toBeNull());
        expect(written()).toBe("See [[");
        type("th");
        await rest();
        // A keyboard that composes can write the whole word anew.
        view().dispatch({
            changes: { from: 4, to: 8, insert: "[[thy" },
            selection: { anchor: 9 },
            userEvent: "input.type.compose",
        });
        await rest();
        expect(dialog()).toBeNull();
        expect(list()).toBeNull();
        type("\n[[");
        await opened();
    });

    it("opens nothing when the cursor only moves behind an old [[", async () => {
        await ready("See [[thy and more", 0);
        view().dispatch({ selection: { anchor: 9 }, userEvent: "select.pointer" });
        await rest();
        expect(dialog()).toBeNull();
        expect(list()).toBeNull();
        type("m");
        await rest();
        expect(dialog()).toBeNull();
    });

    it("opens nothing for a pasted [[", async () => {
        await ready("See ");
        type("[[", 0, "input.paste");
        await rest();
        expect(dialog()).toBeNull();
    });

    it("opens nothing in code", async () => {
        await ready("```\nab\n```", 6);
        type("[");
        type("[");
        await rest();
        expect(dialog()).toBeNull();
        expect(list()).toBeNull();
    });

    it("opens nothing for [[ typed in a table cell", async () => {
        const atOnce = vi.fn(() => true);
        const everything = vi.fn();
        const table = await Table.with(undefined, { atOnce, oneverything: everything });
        table.click(1, 0);
        table.write("Bean [[");
        await rest();
        expect(table.text()).toContain("Bean [[");
        expect(everything).not.toHaveBeenCalled();
    });

    // The row of tools that stands above the keyboard for chosen words.
    async function linkTool(note: string, from: number, to: number): Promise<void> {
        await ready(note, from, FormatHarness);
        view().contentDOM.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        view().dispatch({ selection: { anchor: from, head: to }, userEvent: "select.pointer" });
        const row = await screen.findByRole("toolbar", { name: "Format" });
        await fireEvent.click(within(row).getByRole("button", { name: "Link" }));
        await screen.findByRole("dialog", { name: "Search" });
    }

    it("opens the picker for the Link tool of chosen words, which the link keeps", async () => {
        await linkTool("Sow the herb now.", 8, 12);
        expect(field().value).toBe("herb");
        expect(written()).toBe("Sow the herb now.");
        await takeThyme();
        expect(written()).toBe("Sow the [[Thyme|herb]] now.");
    });

    it("leaves the chosen words when the picker of the Link tool is closed", async () => {
        await linkTool("Sow the herb now.", 8, 12);
        phone.back();
        await waitFor(() => expect(dialog()).toBeNull());
        expect(written()).toBe("Sow the herb now.");
    });

    async function change(note: string, place: number): Promise<void> {
        await ready(note, 0);
        vi.spyOn(EditorView.prototype, "posAtCoords").mockReturnValue(place);
        await fireEvent.contextMenu(content());
        await fireEvent.click(screen.getByRole("menuitem", { name: "Change where it goes" }));
        await screen.findByRole("dialog", { name: "Search" });
    }

    it("opens the picker to change a link, and keeps the words that it shows", async () => {
        await change("See [[Mint|the herb]] now.", 8);
        expect(field().value).toBe("the herb");
        await takeThyme();
        expect(written()).toBe("See [[Thyme|the herb]] now.");
    });

    it("changes a link with no words of its own to the other name", async () => {
        await change("See [[Mint]] now.", 7);
        expect(field().value).toBe("Mint");
        await takeThyme();
        expect(written()).toBe("See [[Thyme]] now.");
    });

    it("leaves the old link when the picker to change it is closed", async () => {
        await change("See [[Mint|the herb]] now.", 8);
        phone.back();
        await waitFor(() => expect(dialog()).toBeNull());
        expect(written()).toBe("See [[Mint|the herb]] now.");
    });
});
