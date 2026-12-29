import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get, writable } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SearchScreen from "../../components/screens/SearchScreen.svelte";
import { SearchSeeds } from "../../components/search/SearchSeeds";
import { EditorMenu } from "../../js/app/editor/EditorMenu";
import type { LinkOpener } from "../../js/app/editor/LinkOpener";
import { FileActions } from "../../js/app/FileActions";
import { Menu } from "../../js/app/overlay/Menu";
import { Modal } from "../../js/app/overlay/Modal";
import { SearchManager } from "../../js/app/SearchManager";
import type { Repo, SearchHit, SearchRequest, SearchResponse } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import Harness from "../pages/Harness.svelte";
import { World } from "../shell/world";

const GARDEN = FakeApi.REPO_ID;

const hit = (repo_id: string, path: string, extra: Partial<SearchHit> = {}): SearchHit => ({
    repo_id,
    path,
    title: path.slice(path.lastIndexOf("/") + 1).replace(/\.\w+$/, ""),
    kind: "Note",
    group: "Text",
    matches: 1,
    excerpt: "",
    at: null,
    ranges: [],
    modified_ms: 0,
    insert: null,
    ...extra,
});

const repo = (id: string, extra: Partial<Repo> = {}) =>
    ({ id, name: id, missing: false, settings: {}, ...extra }) as unknown as Repo;

/** Answers for each notebook only when the test says so. */
class HeldApi extends FakeApi {
    readonly asked: {
        id: string;
        request: SearchRequest;
        answer: (hits: SearchHit[]) => void;
        fail: () => void;
    }[] = [];

    override search(request: SearchRequest): Promise<SearchResponse> {
        return new Promise((resolve, reject) =>
            this.asked.push({
                id: request.repo_ids.join(","),
                request,
                answer: (hits) => {
                    const count = hits.length;
                    resolve({
                        hits,
                        found: count,
                        matches: count,
                        notes: count,
                        notebooks: [],
                        folders: [],
                    });
                },
                fail: () => reject(new Error("broken")),
            }),
        );
    }

    last(id: string) {
        return this.asked.filter((one) => one.id === id).at(-1)!;
    }
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("search over several notebooks", () => {
    const open = (
        ids: (string | Repo)[],
        folder: { repoId: string; path: string } | null = null,
    ) => {
        const api = new HeldApi();
        const list = ids.map((one) => (typeof one === "string" ? repo(one) : one));
        const pool = writable(list);
        const chosen = writable(list);
        const all = writable([...list, repo("hidden")]);
        const manager = new SearchManager(api, all, pool, chosen, folder);
        const paths = () => get(manager.state).hits.map((one) => `${one.repo_id} ${one.path}`);
        return { api, manager, pool, chosen, paths };
    };

    it("asks each shown notebook by itself and says which were not searched", async () => {
        const { api, manager } = open(["a", "b"]);
        void manager.search("x");
        expect(api.asked.map((one) => one.id)).toEqual(["a", "b"]);
        expect(get(manager.notSearched).map((one) => one.id)).toEqual(["hidden"]);
    });

    it("shows what is there in the order of the notebooks, and keeps the choice", async () => {
        const { api, manager, paths } = open(["a", "b"]);
        void manager.search("x");
        api.last("b").answer([hit("b", "one.md"), hit("b", "two.md")]);
        await settle();
        expect(paths()).toEqual(["b one.md", "b two.md"]);
        expect(get(manager.state).answered).toBe(false);
        manager.step(1);

        api.last("a").answer([hit("a", "name.md", { group: "Name" }), hit("a", "one.md")]);
        await settle();

        expect(paths()).toEqual(["a name.md", "a one.md", "b one.md", "b two.md"]);
        expect(manager.chosen()).toMatchObject({ repo_id: "b", path: "two.md" });
        expect(get(manager.state).answered).toBe(true);
    });

    it("drops the answers of an older question from every notebook", async () => {
        const { api, manager, paths } = open(["a", "b"]);
        void manager.search("x");
        const [first, second] = api.asked;
        void manager.search("xy");
        api.last("a").answer([hit("a", "new.md")]);
        first.answer([hit("a", "old.md")]);
        second.answer([hit("b", "old.md")]);
        await settle();
        expect(paths()).toEqual(["a new.md"]);
    });

    it("names a broken or gone notebook and keeps the others", async () => {
        const { api, manager, paths } = open(["a", "b", repo("gone", { missing: true })]);
        void manager.search("x");
        expect(api.asked.map((one) => one.id)).toEqual(["a", "b"]);
        api.last("b").fail();
        api.last("a").answer([hit("a", "one.md")]);
        await settle();
        expect(paths()).toEqual(["a one.md"]);
        expect(get(manager.state).failed.sort()).toEqual(["b", "gone"]);
        expect(get(manager.state).broken).toBe(false);
    });

    it("says that the search did not work when no notebook answers", async () => {
        const { api, manager } = open(["a"]);
        void manager.search("x");
        api.last("a").fail();
        await settle();
        expect(get(manager.state)).toMatchObject({ broken: true, answered: true });
    });

    it("shows 100 in all, with room for every notebook", async () => {
        const { api, manager } = open(["a", "b"]);
        void manager.search("x");
        const many = (id: string, count: number) =>
            Array.from({ length: count }, (_, index) => hit(id, `${index}.md`));
        api.last("a").answer(many("a", 150));
        api.last("b").answer(many("b", 5));
        await settle();
        const { hits, matches } = get(manager.state);
        expect(hits).toHaveLength(100);
        expect(hits.filter((one) => one.repo_id === "b")).toHaveLength(5);
        expect(matches).toBe(155);
    });

    it("counts each notebook and leaves out an unticked one without asking again", async () => {
        const { api, manager, chosen, paths } = open(["a", "b"]);
        void manager.search("x");
        api.last("a").answer([hit("a", "one.md")]);
        api.last("b").answer([hit("b", "one.md"), hit("b", "two.md")]);
        await settle();
        chosen.set([repo("a")]);
        expect(paths()).toEqual(["a one.md"]);
        expect(get(manager.state).counts).toEqual({ a: 1, b: 2 });
        expect(api.asked).toHaveLength(2);
    });

    it("shows Names, In text and By folder, the notebooks in their order in each", async () => {
        const { api, manager, paths } = open(["a", "b"]);
        void manager.search("x");
        const found = (id: string) => [
            hit(id, "name.md", { group: "Name" }),
            hit(id, "text.md"),
            hit(id, "folder.md", { group: "Folder" }),
        ];
        api.last("b").answer(found("b"));
        api.last("a").answer(found("a"));
        await settle();
        expect(paths()).toEqual([
            "a name.md",
            "b name.md",
            "a text.md",
            "b text.md",
            "a folder.md",
            "b folder.md",
        ]);
    });

    it("asks for the folder of its notebook, and again without it when it goes", async () => {
        const { api, chosen } = open(["a", "b"]);
        chosen.set([repo("a")]);
        const api2 = new HeldApi();
        const pool = writable([repo("a"), repo("b")]);
        const limited = new SearchManager(api2, pool, pool, chosen, {
            repoId: "a",
            path: "Beds",
        });
        void limited.search("x");
        expect(api2.asked.map((one) => [one.id, one.request.folder])).toEqual([
            ["a", "Beds"],
            ["b", null],
        ]);
        expect(get(limited.state).folder).toBe("Beds");

        chosen.set([repo("a"), repo("b")]);
        expect(get(limited.state).folder).toBe("");
        expect(api2.asked.slice(2).map((one) => [one.id, one.request.folder])).toEqual([
            ["a", null],
            ["b", null],
        ]);
        expect(api.asked).toHaveLength(0);
        limited.cleanup();
    });
});

describe("search for the chosen words of a note", () => {
    const searched = (doc: string) => {
        const view = new EditorView({
            state: EditorState.create({ doc, selection: { anchor: 0, head: doc.length } }),
        });
        const menu = new EditorMenu(
            new FakeApi(),
            GARDEN,
            "Note.md",
            {} as LinkOpener,
            () => undefined,
        );
        const entry = menu
            .textEntries(view)
            .find((one) => Menu.isItem(one) && one.label === "Search for this");
        menu.searchFor(view);
        view.destroy();
        const disabled = entry && Menu.isItem(entry) && !!entry.disabled;
        return { query: SearchSeeds.take().query, disabled };
    };

    it.each([
        ["barrel", "barrel"],
        [" rain barrel ", '"rain barrel"'],
        ['the "old" barrel', "the old barrel"],
        ['a 5" pipe', '"a 5" pipe'],
        ['"barrel"', "barrel"],
        ["\n  \nrain barrel\nsecond line", '"rain barrel"'],
    ])("searches %j", (chosen, query) => {
        expect(searched(chosen)).toEqual({ query, disabled: false });
    });

    it("is not offered for spaces alone", () => {
        expect(searched("  \n ").disabled).toBe(true);
    });
});

describe("search panel over several notebooks", () => {
    let world: World;
    const ids = new Map<string, string>();

    beforeEach(async () => {
        await World.clear();
        SearchSeeds.take();
        world = new World();
        ids.clear();
        for (const name of ["Shed", "Stories", "Recipes"]) {
            const added = await world.api.addRepo({
                kind: "Open",
                root: `C:/samples/${name}`,
                sync: false,
                make: false,
            });
            ids.set(name, added.id);
        }
        for (const id of [GARDEN, ids.get("Shed")!]) {
            world.api.changeOnDisk(id, "Beds/Plan.md", "the barrel");
        }
        world.api.changeOnDisk(ids.get("Stories")!, "Tale.md", "a barrel");
        await world.services.repos.start();
    });

    const show = async (...hidden: string[]) => {
        for (const name of hidden) await world.services.shown.toggle(ids.get(name)!);
        const onclose = vi.fn();
        render(Harness, {
            props: {
                services: world.services,
                screen: SearchScreen,
                props: { repoId: GARDEN, onclose },
            },
        });
        return { onclose };
    };
    const type = (value: string) =>
        fireEvent.input(screen.getByPlaceholderText("Search notes and artifacts"), {
            target: { value },
        });
    const options = async (count: number) => {
        await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(count));
        return screen.getAllByRole("option");
    };

    it("asks only shown notebooks and names the notebook of each result", async () => {
        const asked = vi.spyOn(world.api, "search");
        await show("Stories", "Recipes");
        await type("barrel");

        const found = await options(2);

        const text = found.map((one) => one.textContent).join("\n");
        expect(text).toContain("Sample notes / Beds");
        expect(text).toContain("Shed / Beds");
        expect(asked.mock.calls.flatMap(([request]) => request.repo_ids).sort()).toEqual(
            [GARDEN, ids.get("Shed")!].sort(),
        );
        expect(screen.queryByRole("button", { name: "All repos" })).toBeNull();
        expect(screen.getByRole("button", { name: "All shown" })).toBeInTheDocument();
    });

    it.each([
        [["Stories"], "Stories is hidden and was not searched."],
        [["Stories", "Recipes"], "Stories and Recipes are hidden and were not searched."],
        [["Stories", "Recipes", "Shed"], "3 hidden notebooks were not searched."],
    ])("names the hidden notebooks %j", async (hidden, line) => {
        await show(...hidden);
        await type("barrel");

        expect(await screen.findByText(line)).toBeInTheDocument();
    });

    it("says that all notebooks are hidden, and shows them all on request", async () => {
        await world.services.shown.toggle(GARDEN);
        await show("Shed", "Stories", "Recipes");
        await type("barrel");

        expect(await screen.findByText("All notebooks are hidden.")).toBeInTheDocument();
        expect(screen.queryByText("Nothing matches")).toBeNull();
        await fireEvent.click(screen.getByRole("button", { name: "Show all" }));

        await options(3);
    });

    it("searches titles only while that is pressed, and is off when search opens anew", async () => {
        const asked = vi.spyOn(world.api, "search");
        await show();
        const titles = () => screen.getByRole("button", { name: "Titles only" });
        expect(titles()).toHaveAttribute("aria-pressed", "false");
        await type("barrel");
        await options(3);

        await fireEvent.click(titles());

        expect(titles()).toHaveAttribute("aria-pressed", "true");
        await waitFor(() => expect(screen.queryAllByRole("option")).toHaveLength(0));
        expect(asked.mock.calls.at(-1)![0].fields).toEqual(["Title"]);
        cleanup();
        await show();
        expect(titles()).toHaveAttribute("aria-pressed", "false");
    });

    it("says that a page is no note, beside its name", async () => {
        world.api.changeOnDisk(GARDEN, "Barrel.html", "<p>barrel</p>");
        await show();
        await type("barrel");
        const found = await options(4);

        const page = found.find((one) => within(one).queryByRole("img", { name: "Page" }))!;

        expect(page).toHaveTextContent("Barrel");
        expect(page.querySelector(".sign")).not.toBeNull();
        expect(screen.getAllByRole("img", { name: "Page" })).toHaveLength(1);
    });

    it("closes only the list of notebooks with Escape in the panel", async () => {
        await show();
        const close = vi.fn();
        const modal = new Modal(document.body, null, close);
        await fireEvent.click(screen.getByRole("button", { name: "All shown" }));
        const list = () => screen.queryByRole("dialog", { name: "Notebooks in this view" });
        await waitFor(() => expect(list()).not.toBeNull());

        await fireEvent.keyDown(screen.getByRole("checkbox", { name: /^Shed/ }), {
            key: "Escape",
        });

        expect(list()).toBeNull();
        expect(close).not.toHaveBeenCalled();
        await fireEvent.keyDown(screen.getByRole("button", { name: "All shown" }), {
            key: "Escape",
        });
        expect(close).toHaveBeenCalled();
        modal.destroy();
    });

    it("opens the one of two notes with the same path that was picked", async () => {
        const opened = vi.spyOn(world.services.tabs, "open").mockResolvedValue(undefined as never);
        await show();
        await type("barrel");
        const found = await options(3);

        await fireEvent.click(found.find((one) => one.textContent?.includes("Shed"))!);

        expect(opened).toHaveBeenCalledWith(
            { kind: "note", repoId: ids.get("Shed"), path: "Beds/Plan.md" },
            { newTab: false },
        );
    });

    it("searches a folder of a hidden notebook alone and leaves the last used one", async () => {
        const stories = ids.get("Stories")!;
        world.api.changeOnDisk(stories, "Drafts/Cask.md", "barrel");
        await world.services.shown.toggle(stories);
        new FileActions(world.services).searchIn(stories, "Drafts");
        const asked = vi.spyOn(world.api, "search");
        await show();
        await type("barrel");

        const found = await options(1);

        expect(found[0]).toHaveTextContent("Stories / Drafts");
        expect(screen.getByText("in Drafts")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Stories" })).toBeInTheDocument();
        expect(get(world.services.repos.current)).not.toBe(stories);
        expect(asked).toHaveBeenCalled();

        // All shown leaves the hidden notebook and the folder.
        await fireEvent.click(screen.getByRole("button", { name: "Stories" }));
        const list = within(screen.getByRole("dialog", { name: "Notebooks in this view" }));
        await fireEvent.click(list.getByRole("checkbox", { name: /^All shown/ }));
        await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(2));
        expect(screen.queryByText("in Drafts")).toBeNull();
    });
});
