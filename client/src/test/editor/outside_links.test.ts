import { EditorView } from "@codemirror/view";
import { createEvent, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import type { LinkPlace, OpenedFile, ResolvedLink } from "../../js/bindings";
import { AppStore } from "../../js/app/services/AppStore";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import { mockInvoke } from "../tauri";
// It keeps the page of the test from moving the selection inside a change.
import "./open";

const PLACE = "outside:logger";
const NOTE = "docs/README.md";
const PICTURES = "Pictures can be added only in a notebook.";

describe("links and writing in a file outside a notebook", () => {
    let world: World;

    const target = () => TabState.target(world.services.tabs.activeTab());
    const note = (path: string, repoId = PLACE) => ({ kind: "note" as const, repoId, path });
    const found = (path: string): OpenedFile => ({
        kind: "Found",
        place: { repo_id: PLACE, path, kind: "Note", modified_ms: 1 },
    });
    const shown = () => document.querySelector<HTMLElement>(".screen:not([hidden])")!;
    const editor = () => {
        const content = shown()?.querySelector<HTMLElement>(".cm-content");
        return content ? EditorView.findFromDOM(content) : null;
    };
    const text = () => editor()!.state.doc.toString();

    // Opens the outside note with this text.
    const open = async (written: string) => {
        world.api.addOutside(PLACE, "soil-logger", {
            [NOTE]: written,
            "docs/other.md": "Other.\n",
            "docs/long.markdown": "Long.\n",
            "docs/bed.png": "picture",
            "docs/sheet.pdf": "sheet",
            "docs/sensor.py": "print()",
            "docs/rain.html": "<p>rain</p>",
        });
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        world.api.arrive(found(NOTE));
        await waitFor(() => expect(editor()?.state.doc.toString()).toBe(written));
    };

    const press = async (label: string) => {
        const link = await waitFor(() => {
            const all = [...shown().querySelectorAll<HTMLElement>(".cm-link")];
            const one = all.find((element) => element.textContent === label);
            expect(one).toBeTruthy();
            return one!;
        });
        await fireEvent.mouseDown(link, { button: 0 });
    };

    // The name of a note in notebooks, as Rust answers for an outside file.
    const inNotebooks = (...places: LinkPlace[]) => {
        const real = world.api.resolveLink.bind(world.api);
        vi.spyOn(world.api, "resolveLink").mockImplementation(
            async (repo, raw, from): Promise<ResolvedLink> =>
                raw === "[[Water plan]]"
                    ? { path: null, heading: null, choices: [], places }
                    : real(repo, raw, from),
        );
    };
    const place = (path: string): LinkPlace => ({
        repo_id: FakeApi.REPO_ID,
        path,
        kind: "Note",
        modified_ms: 1,
    });

    const paste = (data: Record<string, string>, ...files: string[]) => {
        const event = new Event("paste", { bubbles: true, cancelable: true });
        const value = {
            files: files.map((name) => new File([name], name)),
            types: Object.keys(data),
            getData: (type: string) => data[type] ?? "",
        };
        Object.defineProperty(event, "clipboardData", { value });
        editor()!.contentDOM.dispatchEvent(event);
    };

    beforeEach(async () => {
        await World.clear();
        const store = await AppStore.load();
        await store.delete("browser-warned");
        mockInvoke({});
        vi.restoreAllMocks();
        world = new World();
    });

    it("opens a Markdown link as a note of the same folder", async () => {
        await open("[Other](other.md)\n");

        await press("Other");

        await waitFor(() => expect(target()).toEqual(note("docs/other.md")));
    });

    it("opens a .markdown file as a note", async () => {
        const given = vi.spyOn(world.api, "openWith");
        await open("[Long](long.markdown)\n");

        await press("Long");

        await waitFor(() => expect(target()).toEqual(note("docs/long.markdown")));
        expect(given).not.toHaveBeenCalled();
    });

    it("gives a picture, a PDF and code to another program, with no tab", async () => {
        const given = vi.spyOn(world.api, "openWith");
        await open("[Bed](bed.png) [Sheet](sheet.pdf) [Code](sensor.py)\n");

        for (const label of ["Bed", "Sheet", "Code"]) await press(label);

        await waitFor(() => expect(given).toHaveBeenCalledTimes(3));
        expect(given.mock.calls).toEqual([
            [PLACE, "docs/bed.png"],
            [PLACE, "docs/sheet.pdf"],
            [PLACE, "docs/sensor.py"],
        ]);
        expect(target()).toEqual(note(NOTE));
    });

    it("asks before a page goes to another program", async () => {
        const given = vi.spyOn(world.api, "openWith");
        await open("[Rain](rain.html)\n");

        await press("Rain");

        expect(await screen.findByText(/this page can use the internet/)).toBeVisible();
        expect(given).not.toHaveBeenCalled();
        await fireEvent.click(screen.getByRole("button", { name: "Choose a program" }));
        await waitFor(() => expect(given).toHaveBeenCalledWith(PLACE, "docs/rain.html"));
        expect(target()).toEqual(note(NOTE));
    });

    it("opens the one note of the notebooks that has the name", async () => {
        world.api.changeOnDisk(FakeApi.REPO_ID, "Water plan.md", "Water.\n");
        inNotebooks(place("Water plan.md"));
        await open("[[Water plan]]\n");

        await press("Water plan");

        await waitFor(() => expect(target()).toEqual(note("Water plan.md", FakeApi.REPO_ID)));
        expect(shown().querySelector(".cm-link-missing")).toBeNull();
    });

    it("asks which note when more notes have the name", async () => {
        world.api.changeOnDisk(FakeApi.REPO_ID, "Water plan.md", "Water.\n");
        world.api.changeOnDisk(FakeApi.REPO_ID, "Old/Water plan.md", "Old.\n");
        inNotebooks(place("Water plan.md"), place("Old/Water plan.md"));
        await open("[[Water plan]]\n");

        await press("Water plan");

        expect(await screen.findByText("Which note?")).toBeInTheDocument();
        await fireEvent.click(screen.getByRole("button", { name: /Old\/Water plan/ }));
        await waitFor(() => expect(target()).toEqual(note("Old/Water plan.md", FakeApi.REPO_ID)));
    });

    it("leaves a name with no note as written, and makes no note", async () => {
        const made = vi.spyOn(world.api, "createNote");
        inNotebooks();
        await open("[[Water plan]]\n");

        // A name that leads nowhere shows as it is written.
        await press("[[Water plan]]");
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(screen.queryByText("New note “Water plan”")).toBeNull();
        expect(made).not.toHaveBeenCalled();
        expect(text()).toBe("[[Water plan]]\n");
        expect(target()).toEqual(note(NOTE));
    });

    it("adds nothing for a pasted picture, and says why", async () => {
        const added = vi.spyOn(world.api, "addAttachment");
        await open("Beds.\n");

        paste({}, "leaf.png");

        expect(await screen.findByText(PICTURES)).toBeInTheDocument();
        expect(added).not.toHaveBeenCalled();
        expect(text()).toBe("Beds.\n");
    });

    it("pastes the text that comes with a picture", async () => {
        const added = vi.spyOn(world.api, "addAttachment");
        await open("Beds.\n");

        paste({ "text/plain": "Mint " }, "leaf.png");

        await waitFor(() => expect(text()).toBe("Mint Beds.\n"));
        expect(added).not.toHaveBeenCalled();
        expect(screen.queryByText(PICTURES)).toBeNull();
    });

    it("pastes text and a link as in a note", async () => {
        await open("Beds.\n");

        paste({ "text/plain": "[Plan](other.md) " });

        await waitFor(() => expect(text()).toBe("[Plan](other.md) Beds.\n"));
    });

    it("adds nothing for a dropped picture or folder, and says why", async () => {
        const added = vi.spyOn(world.api, "addAttachment");
        await open("Beds.\n");
        const dataTransfer = {
            types: ["Files"],
            files: [new File(["leaf"], "leaf.png")],
            items: [],
        };

        // Above the text, where the test page needs no layout.
        const event = createEvent.drop(editor()!.contentDOM, { dataTransfer });
        Object.defineProperty(event, "clientY", { value: -10 });
        await fireEvent(editor()!.contentDOM, event);

        expect(await screen.findByText(PICTURES)).toBeInTheDocument();
        expect(added).not.toHaveBeenCalled();
        expect(text()).toBe("Beds.\n");
    });

    it("reads no picture from the clipboard for the menu", async () => {
        const added = vi.spyOn(world.api, "addAttachment");
        const item = (type: string, value: string) => ({
            types: [type],
            getType: async () => new Blob([value], { type }),
        });
        Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: { read: async () => [item("image/png", "x"), item("text/plain", "Mint ")] },
        });
        await open("Beds.\n");

        await fireEvent.contextMenu(editor()!.contentDOM, { button: 2 });
        expect(screen.queryByRole("menuitem", { name: /Attach file/ })).toBeNull();
        await fireEvent.click(await screen.findByRole("menuitem", { name: /Paste/ }));

        await waitFor(() => expect(text()).toContain("Mint "));
        expect(added).not.toHaveBeenCalled();
    });

    it("offers no change of where a link goes, and keeps the text", async () => {
        await open("[Other](other.md)\n");

        await fireEvent.contextMenu(editor()!.contentDOM, { button: 2 });

        expect(
            await screen.findByRole("menuitem", { name: /Remove link, keep text/ }),
        ).toBeVisible();
        expect(screen.queryByRole("menuitem", { name: /Change where it goes/ })).toBeNull();
        expect(text()).toBe("[Other](other.md)\n");
    });

    it("writes no empty link, and a link of a chosen word", async () => {
        await open("Mint beds.\n");
        const view = editor()!;
        const key = () =>
            fireEvent.keyDown(view.contentDOM, { key: "k", code: "KeyK", ctrlKey: true });

        await key();
        expect(text()).toBe("Mint beds.\n");

        view.dispatch({ selection: { anchor: 0, head: 4 } });
        await key();
        expect(text()).toBe("[[Mint]] beds.\n");
    });

    it("opens no list for [[", async () => {
        await open("Beds.\n");
        const view = editor()!;
        view.focus();

        view.dispatch({
            changes: { from: 0, insert: "[[" },
            selection: { anchor: 2 },
            userEvent: "input.type",
        });
        await new Promise((resolve) => setTimeout(resolve, 200));

        expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("keeps a loaded page for its tab only, until the tab closes", async () => {
        mockInvoke({
            artifact_access: () => ({
                url: "about:blank",
                external: false,
                restart: false,
                ask: true,
            }),
            artifact_storage_all: () => ({}),
        });
        const frame = () => shown().querySelector("iframe");
        const load = () => screen.findByRole("button", { name: "Load" });
        await open("![Rain](rain.html)\n");

        await load();
        expect(document.querySelector("iframe")).toBeNull();
        expect(screen.queryByRole("button", { name: "Expand" })).toBeNull();
        await fireEvent.click(await load());
        await waitFor(() => expect(frame()).toBeTruthy());

        // The screen of the note goes away and is made again in the same tab.
        await world.services.tabs.open(note("docs/other.md"));
        await waitFor(() => expect(text()).toBe("Other.\n"));
        await world.services.tabs.back();
        await waitFor(() => expect(frame()).toBeTruthy());
        expect(screen.queryByRole("button", { name: "Load" })).toBeNull();

        await world.services.tabs.close(world.services.tabs.activeTab()!.id);
        await waitFor(() => expect(document.querySelector("iframe")).toBeNull());
        await world.services.tabs.reopen();

        await load();
        expect(document.querySelector("iframe")).toBeNull();
    });
});
