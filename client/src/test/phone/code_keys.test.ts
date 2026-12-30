import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, describe, expect, it } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;
const PATH = "Tools/water.py";
const TEXT = "def water():\n  beds\n  rain\n";
const NAMES = [
    "Tab",
    "Braces",
    "Brackets",
    "Square brackets",
    "Quote",
    "Equals",
    "Less than",
    "Slash",
    "Undo",
];

const content = () => document.querySelector<HTMLElement>(".cm-content")!;
const editor = () => EditorView.findFromDOM(content())!;
const doc = () => editor().state.doc.toString();
const row = () => screen.queryByRole("toolbar", { name: "Code keys" });
const key = (name: string) => within(row()!).getByRole("button", { name });
const press = (name: string) => fireEvent.click(key(name));
const choose = (anchor: number, head = anchor) =>
    editor().dispatch({ selection: { anchor, head } });
const chosen = () => {
    const { main } = editor().state.selection;
    return [main.anchor, main.head];
};

async function start(text = TEXT, readOnly = false) {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
        configurable: true,
        get: () => 390,
    });
    await World.clear();
    const world = new World(true);
    if (readOnly) {
        const open = world.api.openDocument.bind(world.api);
        world.api.openDocument = async (repo, at) => ({
            ...(await open(repo, at)),
            read_only: "The file is read-only",
        });
    }
    world.api.changeOnDisk(REPO, PATH, text);
    render(AppShell, { props: { services: world.services } });
    await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    await world.services.tabs.open({ kind: "code", repoId: REPO, path: PATH });
    await waitFor(() => expect(content()).toBeTruthy());
    return world;
}

async function typing(text = TEXT) {
    const world = await start(text);
    await fireEvent.focusIn(content());
    await waitFor(() => expect(row()).toBeTruthy());
    return world;
}

afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
});

describe("the row of keys of a code file", () => {
    it("shows only while the code has the focus", async () => {
        await start();
        expect(row()).toBeNull();

        await fireEvent.focusIn(content());
        await waitFor(() => expect(row()).toBeTruthy());
        const names = within(row()!)
            .getAllByRole("button")
            .map((one) => one.getAttribute("aria-label"));
        expect(names).toEqual(NAMES);
        expect(screen.queryByRole("toolbar", { name: "Edit" })).toBeNull();

        await fireEvent.focusOut(content());
        expect(row()).toBeNull();
    });

    it("keeps the focus in the code on a press", async () => {
        await typing();

        for (const type of ["pointerdown", "mousedown"]) {
            const event = new MouseEvent(type, { bubbles: true, cancelable: true });
            key("Braces").dispatchEvent(event);
            expect(event.defaultPrevented).toBe(true);
        }
    });

    it("writes the indent of the file with Tab", async () => {
        await typing();
        choose(0);

        await press("Tab");

        expect(doc()).toBe(`  ${TEXT}`);
        expect(chosen()).toEqual([2, 2]);
    });

    it("writes a tab in a file that uses tabs", async () => {
        await typing("if rain:\n\tstop()\n");
        choose(0);

        await press("Tab");

        expect(doc()).toBe("\tif rain:\n\tstop()\n");
    });

    it("moves the chosen lines with Tab", async () => {
        await typing();
        choose(15, 24);

        await press("Tab");

        expect(doc()).toBe("def water():\n    beds\n    rain\n");
    });

    it.each([
        ["Braces", "{", "}"],
        ["Brackets", "(", ")"],
        ["Square brackets", "[", "]"],
    ])("writes both signs of %s around the cursor or the words", async (name, open, close) => {
        await typing("beds");
        choose(4);
        await press(name);
        expect(doc()).toBe(`beds${open}${close}`);
        expect(chosen()).toEqual([5, 5]);

        choose(0, 4);
        await press(name);
        expect(doc()).toBe(`${open}beds${close}${open}${close}`);
        expect(chosen()).toEqual([1, 5]);
    });

    it("writes around the words at every cursor", async () => {
        await typing("a b");
        editor().dispatch({
            selection: EditorSelection.create([
                EditorSelection.range(0, 1),
                EditorSelection.range(2, 3),
            ]),
        });

        await press("Brackets");

        expect(doc()).toBe("(a) (b)");
    });

    it.each([
        ["Quote", '"'],
        ["Equals", "="],
        ["Less than", "<"],
        ["Slash", "/"],
    ])("writes the sign of %s in the place of the selection", async (name, sign) => {
        await typing("beds");
        choose(4);
        await press(name);
        expect(doc()).toBe(`beds${sign}`);
        expect(chosen()).toEqual([5, 5]);

        choose(0, 4);
        await press(name);
        expect(doc()).toBe(`${sign}${sign}`);
    });

    it("takes back the last change, and Undo stays when there is none", async () => {
        await typing("beds");
        expect(key("Undo")).toHaveAttribute("aria-disabled", "true");
        await press("Undo");
        expect(doc()).toBe("beds");

        choose(4);
        await press("Equals");
        await press("Slash");
        await waitFor(() => expect(key("Undo")).not.toHaveAttribute("aria-disabled"));
        await press("Undo");
        expect(doc()).toBe("beds=");

        await press("Undo");
        expect(doc()).toBe("beds");
        await waitFor(() => expect(key("Undo")).toHaveAttribute("aria-disabled", "true"));
        expect(within(row()!).getAllByRole("button").at(-1)).toBe(key("Undo"));
    });

    it("saves what a key wrote", async () => {
        const world = await typing("beds");
        choose(4);

        await press("Equals");
        window.dispatchEvent(new Event("blur"));

        await waitFor(async () =>
            expect((await world.api.openDocument(REPO, PATH)).text).toBe("beds="),
        );
    });

    it("writes nothing in a file that is only read", async () => {
        await start("beds", true);
        await fireEvent.focusIn(content());
        await waitFor(() => expect(row()).toBeTruthy());
        expect(editor().state.facet(EditorState.readOnly)).toBe(true);

        for (const name of NAMES) await press(name);

        expect(doc()).toBe("beds");
    });
});
