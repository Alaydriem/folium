import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { TargetKinds } from "../../components/shell/TargetKinds";
import { TabLook } from "../../components/shell/TabLook";
import { TabState } from "../../components/shell/TabState";
import { MenuBuilder } from "../../js/app/MenuBuilder";
import { Menu } from "../../js/app/overlay/Menu";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;
const PATH = "Tools/water.py";
const TEXT = "DRY_DAYS = 3\nprint(DRY_DAYS)\n";

let world: World;

const editor = () => EditorView.findFromDOM(document.querySelector<HTMLElement>(".cm-content")!)!;
const type = (insert: string) => {
    const view = editor();
    view.dispatch({ changes: { from: 0, insert }, userEvent: "input.type" });
};
const text = async (path = PATH) => (await world.api.openDocument(REPO, path)).text;
const target = () => TabState.target(world.services.tabs.activeTab())!;
const code = (path = PATH) => ({ kind: "code" as const, repoId: REPO, path });
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

async function start(mobile = false, content = TEXT, path = PATH) {
    await World.clear();
    world = new World(mobile);
    const open = world.api.openDocument.bind(world.api);
    // Rust refuses a file with a zero byte.
    world.api.openDocument = async (repo, at) => {
        const document = await open(repo, at);
        if (document.text.includes("\0")) throw "the file is not text";
        return document;
    };
    world.api.changeOnDisk(REPO, path, content);
    world.api.changeOnDisk(REPO, "Tools/Other.md", "Red");
    render(AppShell, { props: { services: world.services } });
    await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    await world.services.tabs.open(code(path));
}

const shown = async () => await waitFor(() => expect(editor()).toBeTruthy());

afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
    Reflect.deleteProperty(navigator, "clipboard");
});

describe("opening a code file", () => {
    it("is the screen of a text file", () => {
        expect(TargetKinds.of("Text")).toBe("code");
        expect(TabLook.label(code())).toBe("water.py");
    });

    it("shows the name, the language, the lines and the text", async () => {
        await start();
        await world.services.tabs.close(world.services.tabs.activeTab()!.id);
        await waitFor(() => expect(document.querySelector(".cm-content")).toBeNull());
        const side = within(screen.getByRole("navigation", { name: "Sidebar" }));
        // The folder can be open already, from when the file was shown.
        if (!side.queryByRole("treeitem", { name: "water.py" })) {
            await fireEvent.click(await side.findByRole("treeitem", { name: /^Tools/ }));
        }
        await fireEvent.click(await side.findByRole("treeitem", { name: "water.py" }));
        await shown();
        expect(target()).toEqual(code());

        expect(editor().state.doc.toString()).toBe(TEXT);
        expect(screen.getByRole("heading", { name: "water.py" })).toBeInTheDocument();
        expect(screen.getByText("Python")).toBeInTheDocument();
        expect(screen.getByText("2 lines")).toBeInTheDocument();
        const page = within(document.querySelector<HTMLElement>(".note-page")!);
        expect(page.getByText("Tools")).toBeInTheDocument();
    });

    it("says Text for a plain file, and counts one line", async () => {
        await start(false, "beds", "Tools/seeds.txt");
        await shown();

        expect(screen.getByText("Text")).toBeInTheDocument();
        expect(screen.getByText("1 line")).toBeInTheDocument();
    });

    it("cannot show a file with a zero byte, and has no editor", async () => {
        await start(false, "a\0b");

        expect(await screen.findByText("Folium cannot show this file.")).toBeInTheDocument();
        expect(document.querySelector(".cm-content")).toBeNull();
    });

    it("does not open a file over 5 MB, says so, and writes nothing", async () => {
        await World.clear();
        world = new World();
        world.api.openDocument = async () => {
            throw "the file is larger than 5 MB";
        };
        const save = vi.spyOn(world.api, "saveDocument");
        const merge = vi.spyOn(world.api, "mergeDocument");
        world.api.changeOnDisk(REPO, PATH, TEXT);
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.tabs.open(code());

        expect(
            await screen.findByText("This file is larger than 5 MB, so Folium does not open it."),
        ).toBeInTheDocument();
        expect(document.querySelector(".cm-content")).toBeNull();
        expect(screen.queryByText("This file did not open.")).toBeNull();
        window.dispatchEvent(new Event("blur"));
        await world.services.tabs.close(world.services.tabs.activeTab()!.id);
        expect(save).not.toHaveBeenCalled();
        expect(merge).not.toHaveBeenCalled();
    });

    it("says why a file is only read", async () => {
        await World.clear();
        world = new World();
        const open = world.api.openDocument.bind(world.api);
        world.api.openDocument = async (repo, at) => ({
            ...(await open(repo, at)),
            read_only: "The file is read-only",
        });
        world.api.changeOnDisk(REPO, PATH, TEXT);
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.tabs.open(code());

        expect(await screen.findByText("The file is read-only")).toBeInTheDocument();
        expect(editor().state.readOnly).toBe(true);
    });

    it("copies the whole text and says so", async () => {
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText },
            configurable: true,
        });
        await start();
        await shown();

        await fireEvent.click(screen.getByRole("button", { name: "Copy all" }));

        expect(writeText).toHaveBeenCalledExactlyOnceWith(TEXT);
        expect(await screen.findByText("Copied")).toBeInTheDocument();
    });
});

describe("saving a code file", () => {
    beforeEach(async () => {
        await start();
        await shown();
    });

    it("saves after the rest", async () => {
        vi.useFakeTimers();
        type("# ");
        await vi.advanceTimersByTimeAsync(999);
        expect(await text()).toBe(TEXT);
        await vi.advanceTimersByTimeAsync(2);
        expect(await text()).toBe(`# ${TEXT}`);
    });

    it("saves at once when the window loses the focus", async () => {
        type("# ");
        window.dispatchEvent(new Event("blur"));
        await settled();

        expect(await text()).toBe(`# ${TEXT}`);
        expect(world.api.notesLeft).toEqual([]);
    });

    it("saves at once when the tab shows another file, and says it was left", async () => {
        type("# ");
        await world.services.tabs.open(world.note("Tools/Other.md"), { newTab: true });

        await waitFor(() => expect(world.api.notesLeft).toEqual([REPO]));
        expect(await text()).toBe(`# ${TEXT}`);
    });

    it("says it was left when the tab closes", async () => {
        type("# ");
        await world.services.tabs.close(world.services.tabs.activeTab()!.id);

        await waitFor(() => expect(world.api.notesLeft).toEqual([REPO]));
        expect(await text()).toBe(`# ${TEXT}`);
    });

    it("saves when the window hides", async () => {
        type("# ");
        Object.defineProperty(document, "visibilityState", {
            value: "hidden",
            configurable: true,
        });
        document.dispatchEvent(new Event("visibilitychange"));
        Reflect.deleteProperty(document, "visibilityState");

        await waitFor(() => expect(world.api.notesLeft).toEqual([REPO]));
        expect(await text()).toBe(`# ${TEXT}`);
    });

    it("shows in a second tab what was saved in the first", async () => {
        await world.services.tabs.open(code(), { copy: true, newTab: true });
        const views = () =>
            [...document.querySelectorAll<HTMLElement>(".cm-content")].map((content) =>
                EditorView.findFromDOM(content)!,
            );
        await waitFor(() => expect(views()).toHaveLength(2));

        views()[1].dispatch({ changes: { from: 0, insert: "# " }, userEvent: "input.type" });
        window.dispatchEvent(new Event("blur"));

        await waitFor(() =>
            expect(views().map((view) => view.state.doc.toString())).toEqual([
                `# ${TEXT}`,
                `# ${TEXT}`,
            ]),
        );
    });

    it("takes a change from the disk", async () => {
        world.api.changeOnDisk(REPO, PATH, "DRY_DAYS = 9\n");

        await waitFor(() => expect(editor().state.doc.toString()).toBe("DRY_DAYS = 9\n"));
        expect(screen.getByText("1 line")).toBeInTheDocument();
    });

    it("says that the file was not saved, keeps the tab, and offers the text", async () => {
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText },
            configurable: true,
        });
        world.api.saveDocument = async () => {
            throw "disk full";
        };
        type("# ");
        window.dispatchEvent(new Event("blur"));

        expect(await screen.findByText("This file was not saved.")).toBeInTheDocument();
        await world.services.tabs.close(world.services.tabs.activeTab()!.id);
        expect(world.services.tabs.activeTab()).not.toBeNull();
        // A notebook that leaves the list takes its screens with it, with no save before.
        await world.services.tabs.keepRepos([]);

        expect(await screen.findByText("water.py was not saved")).toBeInTheDocument();
        await fireEvent.click(screen.getByRole("button", { name: "Copy text" }));
        await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(`# ${TEXT}`));
    });

    it("keeps text that waits when the name changes, with its ending", async () => {
        const rename = world.api.renameEntry.bind(world.api);
        world.api.renameEntry = async (...args) => {
            type("# ");
            return rename(...args);
        };
        const title = screen.getByRole("heading", { name: "water.py" });
        title.textContent = "rain.py";
        await fireEvent.input(title);
        await fireEvent.keyDown(title, { key: "Enter" });

        await waitFor(() => expect(target().path).toBe("Tools/rain.py"));
        await waitFor(async () => expect(await text("Tools/rain.py")).toBe(`# ${TEXT}`));
        await waitFor(() => expect(editor().state.doc.toString()).toBe(`# ${TEXT}`));
        await expect(text()).rejects.toBeTruthy();
    });

    it("keeps text that is typed while the tab moves to the new name", async () => {
        const list = world.api.listTree.bind(world.api);
        const rename = world.api.renameEntry.bind(world.api);
        let renamed = false;
        let typed = false;
        world.api.renameEntry = async (...args) => {
            const done = await rename(...args);
            renamed = true;
            return done;
        };
        world.api.listTree = async (repo) => {
            const now = document.querySelector(".cm-content") && editor().state.doc.toString();
            if (renamed && !typed && now !== null) {
                await settled();
                type("# ");
                typed = true;
            }
            return list(repo);
        };
        const title = screen.getByRole("heading", { name: "water.py" });
        title.textContent = "rain.py";
        await fireEvent.input(title);
        await fireEvent.keyDown(title, { key: "Enter" });

        await waitFor(() => expect(typed).toBe(true));
        await waitFor(async () => expect(await text("Tools/rain.py")).toBe(`# ${TEXT}`));
        await waitFor(() => expect(editor().state.doc.toString()).toBe(`# ${TEXT}`));
    });
});

describe("a code file on a phone", () => {
    const width = () =>
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get: () => 390,
        });

    it("has the name and the folder in the bar, then Copy and the menu", async () => {
        width();
        await start(true);
        await shown();

        const bar = document.querySelector<HTMLElement>(".code-screen .phone-top")!;
        expect(bar).toHaveTextContent("water.py");
        expect(bar).toHaveTextContent("Tools");
        const names = [...bar.querySelectorAll("button")].map((one) =>
            one.getAttribute("aria-label"),
        );
        expect(names).toEqual(["Back", "Copy all", "More"]);
    });

    it("saves at once when the phone goes back", async () => {
        width();
        await start(true);
        await shown();
        type("# ");

        await fireEvent.click(screen.getByRole("button", { name: "Back" }));
        await settled();

        expect(await text()).toBe(`# ${TEXT}`);
    });
});

describe("the menu of a text file", () => {
    it("opens it and copies its link, and has no browser", async () => {
        await World.clear();
        world = new World();
        world.api.changeOnDisk(REPO, PATH, TEXT);
        const entry = (await world.api.listTree(REPO)).find((one) => one.path === PATH)!;

        const labels = new MenuBuilder(world.services)
            .entry(REPO, entry)
            .filter(Menu.isItem)
            .map((item) => item.label);

        expect(labels).toEqual(expect.arrayContaining(["Open", "Open in a new tab", "Copy link"]));
        expect(labels).not.toContain("Open in browser");
        expect(labels).not.toContain("History");
    });
});

describe("the More menu of a code screen on a phone", () => {
    async function labels(path: string) {
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get: () => 390,
        });
        await start(true, TEXT, path);
        await shown();
        await waitFor(() => expect(get(world.services.tree.trees)[REPO]).toBeTruthy());

        await fireEvent.click(screen.getByRole("button", { name: "More" }));

        return get(world.services.overlays.store.menu)!
            .entries.filter(Menu.isItem)
            .map((item) => item.label);
    }

    it("has the lines of a page for the code of a page, without the ways to open it", async () => {
        const lines = await labels("Tools/plan.html");

        expect(lines).toContain("Open in browser");
        expect(lines).not.toContain("Open");
        expect(lines).not.toContain("Edit code");
    });

    it("keeps the lines of a text file for one", async () => {
        const lines = await labels(PATH);

        expect(lines).toContain("Copy link");
        expect(lines).not.toContain("Open");
        expect(lines).not.toContain("Open in browser");
    });
});
