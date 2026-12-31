import { EditorState, Prec, StateEffect } from "@codemirror/state";
import { render, screen } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FormatBar from "../../components/editor/FormatBar.svelte";
import FormatTools from "../../components/look/panels/FormatTools.svelte";
import { FormatBarPlace } from "../../js/app/editor/FormatBarPlace";
import { FormatBarState } from "../../js/app/editor/FormatBarState";
import { InlineFormat } from "../../js/app/editor/InlineFormat";
import { InlineRewrite } from "../../js/app/editor/InlineRewrite";
import { NoteEditor } from "../../js/app/editor/NoteEditor";
import { OpenNote } from "./open";
import { SlowClock } from "./slow_clock";
import { Table } from "./table_page";

describe("the place of the bar", () => {
    const room = { top: 100, bottom: 700, left: 200, right: 900 };
    const bar = { width: 300, height: 40 };
    const words = (top: number, left = 500, right = 560) => ({
        top,
        bottom: top + 20,
        left,
        right,
    });

    it("is above the words, and below them where there is no room", () => {
        expect(FormatBarPlace.at(words(300), bar, room, false)).toEqual({ top: 252, left: 380 });
        expect(FormatBarPlace.at(words(120), bar, room, false)!.top).toBe(148);
    });

    it("is below the handles of a finger, or above the words at the lower edge", () => {
        expect(FormatBarPlace.at(words(300), bar, room, true)!.top).toBe(344);
        expect(FormatBarPlace.at(words(660), bar, room, true)!.top).toBe(612);
    });

    it("stays inside the pane", () => {
        expect(FormatBarPlace.at(words(300, 210, 240), bar, room, false)!.left).toBe(208);
        expect(FormatBarPlace.at(words(300, 860, 890), bar, room, false)!.left).toBe(592);
        const tall = { top: 50, bottom: 900, left: 200, right: 900 };
        expect(FormatBarPlace.at(tall, bar, room, false)!.top).toBe(652);
    });

    it("is nowhere when the words are out of sight", () => {
        expect(FormatBarPlace.at(words(60), bar, room, false)).toBeNull();
        expect(FormatBarPlace.at(words(720), bar, room, false)).toBeNull();
    });

    it("opens a menu away from the words where it has room", () => {
        expect(FormatBarPlace.up(452, bar, words(500), room, 280)).toBe(true);
        expect(FormatBarPlace.up(252, bar, words(300), room, 280)).toBe(false);
        expect(FormatBarPlace.up(148, bar, words(120), room, 280)).toBe(false);
    });
});

describe("when the bar shows", () => {
    let note: OpenNote;
    let format: FormatBarState;
    const shown = () => get(format.view).shown;
    const pointer = (name: string, on: EventTarget, pointerType: string) =>
        on.dispatchEvent(Object.assign(new Event(name, { bubbles: true }), { pointerType }));
    const focus = (name: "focusin" | "focusout") =>
        note.editor.view.contentDOM.dispatchEvent(new FocusEvent(name, { bubbles: true }));

    async function open(text: string): Promise<void> {
        note = await OpenNote.with(text, { format: (update) => format?.update(update) });
        format = new FormatBarState(note.editor.view, note.editor.menu!);
        focus("focusin");
    }

    beforeEach(() => open("one two  three"));

    it("shows for selected words, while the text has the focus", () => {
        expect(shown()).toBe(false);
        note.select(0, 3);
        expect(shown()).toBe(true);
        focus("focusout");
        expect(shown()).toBe(false);
    });

    it("waits for the mouse button, and not for a finger", () => {
        const { dom } = note.editor.view;
        pointer("pointerdown", dom, "mouse");
        note.select(0, 3);
        expect(shown()).toBe(false);
        pointer("pointerup", window, "mouse");
        expect(get(format.view)).toMatchObject({ shown: true, touch: false });
        pointer("pointerdown", dom, "touch");
        expect(get(format.view)).toMatchObject({ shown: true, touch: true });
    });

    it("stays away while the person drags the words to another place", () => {
        note.select(0, 3);
        pointer("pointerdown", note.editor.view.dom, "mouse");
        // The browser ends the press itself when it starts to move the words.
        pointer("pointercancel", window, "mouse");
        expect(shown()).toBe(false);
        window.dispatchEvent(new Event("dragend"));
        expect(shown()).toBe(true);
    });

    it("does not show for spaces, for two selections, or over a menu", async () => {
        note.select(7, 9);
        expect(shown()).toBe(false);
        const { EditorSelection } = await import("@codemirror/state");
        note.editor.view.dispatch({
            selection: EditorSelection.create([
                EditorSelection.range(0, 3),
                EditorSelection.range(4, 7),
            ]),
        });
        expect(shown()).toBe(false);
        note.select(0, 3);
        format.block(true);
        expect(shown()).toBe(false);
        format.block(false);
        expect(shown()).toBe(true);
    });

    it("does not show in a note that is only read", () => {
        note.editor.view.dispatch({
            effects: StateEffect.appendConfig.of(Prec.highest(EditorState.readOnly.of(true))),
        });
        note.select(0, 3);
        expect(shown()).toBe(false);
    });

    it("goes away with Escape until other words are chosen", () => {
        note.select(0, 3);
        note.key("Escape");
        expect(shown()).toBe(false);
        note.editor.view.dispatch({ changes: { from: 14, insert: "!" } });
        expect(shown()).toBe(false);
        note.select(4, 7);
        expect(shown()).toBe(true);
    });

    it("stays on the same words when the disk changes, and goes when they are gone", () => {
        const disk = (changes: { from: number; to?: number; insert?: string }) =>
            note.editor.view.dispatch({ changes, annotations: NoteEditor.fromDisk.of(true) });
        note.select(4, 7);
        disk({ from: 0, insert: "new " });
        const { from, to } = get(format.view).state.selection.main;
        expect(get(format.view).state.sliceDoc(from, to)).toBe("two");
        expect(shown()).toBe(true);
        disk({ from: 0, to: 13 });
        expect(shown()).toBe(false);
    });
});

describe("words in a cell of a table", () => {
    async function open() {
        let format: FormatBarState | null = null;
        const table = await Table.with(undefined, { format: (update) => format?.update(update) });
        const { view, menu } = table.note.editor;
        format = new FormatBarState(view, menu!);
        table.click(1, 0);
        const choose = (from: number, to: number) => {
            table.field!.setSelectionRange(from, to);
            OpenNote.selectionMoved();
        };
        return { table, choose, format, shown: () => get(format!.view).shown };
    }

    it("show the bar, and it goes with the choice", async () => {
        const { table, choose, shown } = await open();
        expect(shown()).toBe(false);
        choose(0, 4);
        expect(shown()).toBe(true);
        choose(4, 4);
        expect(shown()).toBe(false);
        choose(0, 4);
        table.key("Escape");
        expect(shown()).toBe(false);
        // The first Escape is for the bar, so the cell stays open.
        expect(table.at()).toEqual([1, 0]);
        choose(1, 4);
        expect(shown()).toBe(true);
        table.key("Tab");
        expect(shown()).toBe(false);
    });

    it("get and lose a format from the bar, which has only the tools that a cell takes", async () => {
        const { table, choose, format } = await open();
        // The page of the test has no layout.
        const box = { top: 0, bottom: 0, left: 0, right: 0 };
        vi.spyOn(table.note.editor.tables!.field, "place", "get").mockReturnValue(box);
        const { container } = render(FormatBar, { format, body: document.body });
        choose(0, 4);
        await tick();
        const buttons = [...container.querySelectorAll<HTMLElement>(".format-bar button")];
        expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
            "Bold",
            "Italic",
            "Strikethrough",
            "Code",
        ]);
        const strike = buttons[2];
        strike.click();
        await tick();
        expect(table.text()).toContain("| ~~Bean~~ | North |");
        expect(strike.getAttribute("aria-pressed")).toBe("true");
        strike.click();
        await tick();
        expect(table.text()).toContain("| Bean | North |");
        expect(strike.getAttribute("aria-pressed")).toBe("false");
    });
});

describe("the floating bar and a block of code", () => {
    const TEXT = "Before\n\n```js\nwater();\n```\n\nAfter";

    async function choose(from: number, to: number, text = TEXT) {
        let format: FormatBarState | null = null;
        const note = await OpenNote.with(text, { format: (update) => format?.update(update) });
        format = new FormatBarState(note.editor.view, note.editor.menu!);
        note.editor.view.contentDOM.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        const { container } = render(FormatBar, { format, body: document.body });
        note.select(from, to);
        await tick();
        return { note, format, bar: () => container.querySelector(".format-bar") };
    }

    const code = TEXT.indexOf("water");
    const block = TEXT.indexOf("```");

    it.each([
        ["code", code, code + 5],
        ["the block with its marks", block, TEXT.lastIndexOf("```") + 3],
    ])("stays away from %s, while the bar of a phone has its tools", async (_, from, to) => {
        const { format, bar } = await choose(from, to);
        expect(bar()).toBeNull();
        expect(get(format.view).shown).toBe(true);
    });

    it.each([
        ["text", 0, 6],
        ["text and code", 0, code + 5],
        ["code and text", code, TEXT.length],
    ])("shows for %s", async (_, from, to) => {
        const { bar } = await choose(from, to);
        expect(bar()).not.toBeNull();
    });

    it.each([
        ["an indented", "x\n\n  ```\n  water\n  ```\n\ny"],
        ["a listed", "x\n\n- ```\n  water\n  ```\n\ny"],
        ["a quoted", "x\n\n> ```\n> water\n> ```\n\ny"],
    ])("stays away from %s block chosen from the start of its line", async (_, text) => {
        const from = text.indexOf("\n\n") + 2;
        const { bar, format } = await choose(from, text.lastIndexOf("```") + 3, text);
        expect(get(format.view).shown).toBe(true);
        expect(bar()).toBeNull();
    });

    it("leaves Escape to others while it stays away", async () => {
        const { note } = await choose(code, code + 5);
        note.key("Escape");
        // The editor got the key, and so left only the cursor.
        expect(note.editor.view.state.selection.main.empty).toBe(true);
    });
});

describe("a very large selection", () => {
    // A little over the size from which the bar waits.
    const LINE = "Water the mint and the sage.\n\n";
    const TEXT = LINE.repeat(Math.ceil(FormatBarState.LARGE / LINE.length) + 10);
    let note: OpenNote;
    let format: FormatBarState;
    let told: number;
    const view = () => get(format.view);
    const rest = () => vi.advanceTimersByTime(FormatBarState.REST);

    beforeEach(async () => {
        note = await OpenNote.with(TEXT, { format: (update) => format?.update(update) });
        vi.useFakeTimers();
        format = new FormatBarState(note.editor.view, note.editor.menu!);
        note.editor.view.contentDOM.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        told = 0;
        format.view.subscribe(() => (told += 1));
        told = 0;
    });

    afterEach(() => {
        format.destroy();
        vi.useRealTimers();
    });

    it("is worked out once, when it rests", () => {
        for (let less = 0; less < 5; less += 1) {
            note.select(0, TEXT.length - less);
            vi.advanceTimersByTime(FormatBarState.REST - 1);
        }
        expect(told).toBe(0);
        vi.advanceTimersByTime(1);
        expect(told).toBe(1);
        expect(view().shown).toBe(true);
        expect(view().state).toBe(note.editor.view.state);
    });

    it("does not wait longer because the window is drawn again", () => {
        note.select(0, TEXT.length);
        vi.advanceTimersByTime(FormatBarState.REST - 1);
        format.update({ selectionSet: false });
        vi.advanceTimersByTime(1);
        expect(view().shown).toBe(true);
    });

    it("leaves the bar of the words before it in place until then", () => {
        note.select(0, 5);
        note.select(0, TEXT.length);
        expect(view().shown).toBe(true);
        expect(view().state.selection.main.to).toBe(5);
        rest();
        expect(view().state.selection.main.to).toBe(TEXT.length);
    });

    it("does not come back when the person chose something else meanwhile", () => {
        note.select(0, TEXT.length);
        note.select(0, 5);
        expect(view().state.selection.main.to).toBe(5);
        note.select(0, TEXT.length);
        note.select(3);
        expect(view().shown).toBe(false);
        const before = told;
        rest();
        expect(told).toBe(before);
        note.select(0, TEXT.length);
        format.destroy();
        rest();
        expect(view().shown).toBe(false);
    });

    it("shows a smaller selection, and its new format, at once", () => {
        note.select(0, 5);
        expect(view().shown).toBe(true);
        InlineFormat.toggle(note.editor.view, "bold");
        expect(InlineFormat.active(view().state, "bold")).toBe(true);
        expect(view().state).toBe(note.editor.view.state);
    });
});

describe("the format of a long selection", () => {
    it.each(["bold", "code"] as const)("is known from its first lines, for %s", async (kind) => {
        const note = await OpenNote.with("Water the mint.\n\n".repeat(200));
        note.select(0, note.text().length);
        const parts = vi.spyOn(InlineRewrite.prototype, "parts");
        const { state } = note.editor.view;
        if (kind !== "code") expect(InlineFormat.can(state, kind)).toBe(true);
        expect(InlineFormat.active(state, kind)).toBe(false);
        expect(parts.mock.calls.length).toBeLessThan(5);
        parts.mockRestore();
    });

    it("is read to the last line before it counts as on", async () => {
        // The parser is still near the top when the words are chosen.
        const note = await SlowClock.run(() => OpenNote.with(`${"**Water**\n\n".repeat(50)}mint`));
        const end = note.text().length;
        note.select(0, end);
        expect(InlineFormat.active(note.editor.view.state, "bold")).toBe(false);
        note.select(0, end - 5);
        expect(InlineFormat.active(note.editor.view.state, "bold")).toBe(true);
    });

    it("can be given when only the last line takes it", async () => {
        const note = await OpenNote.with(`${"---\n\n".repeat(20)}mint`);
        note.select(1, note.text().length);
        expect(InlineFormat.can(note.editor.view.state, "bold")).toBe(true);
        note.select(1, note.text().length - 5);
        expect(InlineFormat.can(note.editor.view.state, "bold")).toBe(false);
    });
});

describe("the format tools", () => {
    let note: OpenNote;

    async function show(text: string, from: number, to: number, props = {}) {
        note = await OpenNote.with(text);
        note.select(from, to);
        const { view, menu } = note.editor;
        const all = { view, menu: menu!, state: view.state, ...props };
        return { ...render(FormatTools, all), again: () => ({ ...all, state: view.state }) };
    }
    const tool = (name: string | RegExp) => screen.getByRole("button", { name });

    it("name each tool with its key, and show what is on and what is off", async () => {
        await show("a **two** b\nc", 4, 7);
        expect(screen.getByRole("toolbar", { name: "Format" })).toBeTruthy();
        expect(tool("Bold").getAttribute("aria-pressed")).toBe("true");
        expect(tool("Bold").title).toBe("Bold (Ctrl+B)");
        expect(tool("Italic").getAttribute("aria-pressed")).toBe("false");
        expect(tool("Text style: Normal text")).toBeTruthy();
        expect(tool("Link").getAttribute("aria-disabled")).toBeNull();
    });

    it("use the keys of a Mac there", async () => {
        await show("two", 0, 3, { mac: true });
        expect(tool("Strikethrough").title).toBe("Strikethrough (Cmd+Shift+X)");
    });

    it("change nothing with a tool that is off", async () => {
        await show("one\ntwo", 0, 7);
        expect(tool("Link").getAttribute("aria-disabled")).toBe("true");
        await userEvent.click(tool("Link"));
        expect(note.text()).toBe("one\ntwo");
    });

    it("format at a press and leave the focus and the words as they are", async () => {
        const { rerender, again } = await show("one two", 4, 7);
        const before = document.activeElement;
        await userEvent.click(tool("Bold"));
        expect(note.text()).toBe("one **two**");
        expect(document.activeElement).toBe(before);
        await rerender(again());
        expect(tool("Bold").getAttribute("aria-pressed")).toBe("true");
    });

    it("change the style from a menu that does not take the focus", async () => {
        await show("one two", 4, 7);
        const before = document.activeElement;
        await userEvent.click(tool(/Text style/));
        expect(document.activeElement).toBe(before);
        expect(
            screen.getByRole("menuitemradio", { name: "Normal text" }).getAttribute("aria-checked"),
        ).toBe("true");
        await userEvent.click(screen.getByRole("menuitemradio", { name: "Heading 2" }));
        expect(note.text()).toBe("## one two");
        expect(screen.queryByRole("menu")).toBeNull();
    });

    it("close such a menu with Escape or a press beside it", async () => {
        await show("one two", 4, 7);
        await userEvent.click(tool("More"));
        await userEvent.keyboard("{Escape}");
        expect(screen.queryByRole("menu")).toBeNull();
        await userEvent.click(tool("More"));
        await userEvent.click(document.body);
        expect(screen.queryByRole("menu")).toBeNull();
    });

    it("offer a new note and a search, as the right-click menu does", async () => {
        await show("one two", 4, 7);
        const search = vi.spyOn(note.editor.menu!, "searchFor").mockImplementation(() => {});
        await userEvent.click(tool("More"));
        expect(screen.getByRole("menuitem", { name: "Move to a new note" })).toBeTruthy();
        await userEvent.click(screen.getByRole("menuitem", { name: "Search for this" }));
        expect(search).toHaveBeenCalledWith(note.editor.view);
    });

    it("give the focus back to the text before a question that a key asked for", async () => {
        await show("one two", 4, 7);
        const { editor } = note;
        const steps: string[] = [];
        vi.spyOn(editor.view, "focus").mockImplementation(() => void steps.push("text"));
        vi.spyOn(editor.menu!, "moveOut").mockImplementation(async () => void steps.push("ask"));
        tool("More").focus();
        await userEvent.keyboard("{Enter}{Enter}");
        expect(steps).toEqual(["text", "ask"]);
    });

    it("are walked with the arrows, and Escape goes back to the text", async () => {
        await show("one two", 4, 7);
        const back = vi.spyOn(note.editor.view, "focus");
        tool(/Text style/).focus();
        await userEvent.keyboard("{ArrowRight}");
        expect(document.activeElement).toBe(tool("Bold"));
        await userEvent.keyboard("{End}");
        expect(document.activeElement).toBe(tool("More"));
        await userEvent.keyboard("{Enter}");
        expect(document.activeElement?.textContent).toContain("Move to a new note");
        await userEvent.keyboard("{Escape}");
        expect(document.activeElement).toBe(tool("More"));
        await userEvent.keyboard("{Escape}");
        expect(back).toHaveBeenCalled();
    });

    it("get the focus from the text with Alt+F10", async () => {
        const { container } = await show("one two", 4, 7);
        const format = new FormatBarState(note.editor.view, note.editor.menu!);
        format.bar(container);
        note.editor.view.contentDOM.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        note.key("F10", { altKey: true });
        expect(document.activeElement).toBe(tool(/Text style/));
        expect(get(format.view).shown).toBe(true);
    });
});
