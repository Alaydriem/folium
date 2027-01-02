import { HtmlBlock } from "../../js/app/html/HtmlBlock";
import { deleteLine, undo } from "@codemirror/commands";
import { EditorSelection } from "@codemirror/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NoteEditorOptions } from "../../js/app/editor/NoteEditorOptions";
import { VersionView } from "../../js/app/editor/VersionView";
import { OpenNote } from "../editor/open";
import { FakeApi } from "../fake_api";

const BLOCK = '<div align="center">\n  <strong>Beds</strong>\n</div>';
const NOTE = `top\n\n${BLOCK}\n\nend`;
const FROM = 5;
const TO = FROM + BLOCK.length;

const content = (note: OpenNote) => note.editor.view.contentDOM;
const drawn = (note: OpenNote) => content(note).querySelector<HTMLElement>(".cm-html-block");
const chosen = (note: OpenNote) => {
    const { from, to } = note.editor.view.state.selection.main;
    return [from, to];
};
const press = (element: Element, init: MouseEventInit = {}) =>
    element.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true, ...init }),
    );

afterEach(() => OpenNote.closeAll());

const open = (text = NOTE, options: Partial<NoteEditorOptions> = {}, api = new FakeApi()) =>
    OpenNote.with(text, options, api);

describe("a block of HTML in a note", () => {
    it("is drawn, also with the caret at its start, and changes no text", async () => {
        const note = await open(`${BLOCK}\n\nend`);
        note.focus();

        expect(note.editor.view.state.selection.main.head).toBe(0);
        expect(drawn(note)!.querySelector("strong")!.textContent).toBe("Beds");
        expect(content(note).textContent).not.toContain("<div");
        expect(note.text()).toBe(`${BLOCK}\n\nend`);
    });

    it("is chosen whole with a press", async () => {
        const note = await open();
        press(drawn(note)!.querySelector("strong")!);

        expect(chosen(note)).toEqual([FROM, TO]);
        expect(drawn(note)!.classList.contains("cm-selected")).toBe(true);
    });

    it("keeps what it drew when only the selection moves", async () => {
        const note = await open();
        const words = drawn(note)!.querySelector("strong");
        press(words!);
        note.select(0);

        expect(drawn(note)!.querySelector("strong")).toBe(words);
        expect(drawn(note)!.classList.contains("cm-selected")).toBe(false);
    });

    it.each(["Enter", "a double click", "the button"])("shows its text with %s", async (way) => {
        const note = await open();
        const block = drawn(note)!;
        if (way === "Enter") {
            press(block);
            note.key("Enter");
        } else if (way === "the button") {
            const button = block.querySelector<HTMLElement>("button")!;
            expect(button.textContent).toBe("Edit HTML");
            button.click();
        } else {
            block.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        }

        expect(drawn(note)).toBeNull();
        expect(content(note).textContent).toContain('<div align="center">');
        expect(chosen(note)).toEqual([FROM, FROM]);
        expect(note.text()).toBe(NOTE);

        note.select(NOTE.length);
        expect(drawn(note)).not.toBeNull();
    });

    it.each(["Delete", "Backspace"])("goes with %s and comes back with Undo", async (key) => {
        const note = await open();
        press(drawn(note)!);
        note.key(key);
        expect(note.text()).toBe("top\n\nend");

        undo(note.editor.view);
        expect(note.text()).toBe(NOTE);
        expect(drawn(note)).not.toBeNull();
    });

    it.each([
        ["Delete", `${BLOCK}\n\nend`, 0, {}],
        ["Backspace", `top\n\n${BLOCK}`, TO, {}],
        ["Delete", `${BLOCK}\n\nend`, 0, { ctrlKey: true }],
        ["Backspace", `top\n\n${BLOCK}`, TO, { ctrlKey: true }],
    ])("is only chosen by the first %s at its edge: %s", async (key, text, caret, modifiers) => {
        const note = await open(text);
        note.select(caret);
        note.key(key, modifiers);
        expect(note.text()).toBe(text);
        const from = text.indexOf(BLOCK);
        expect(chosen(note)).toEqual([from, from + BLOCK.length]);

        note.key(key);
        expect(note.text()).not.toContain("<div");
        undo(note.editor.view);
        expect(note.text()).toBe(text);
    });

    it("loses no line to the command that deletes the line beside it", async () => {
        const text = `${BLOCK}\n\nend`;
        const note = await open(text);
        deleteLine(note.editor.view);

        expect(note.text()).toBe(text);
        expect(chosen(note)).toEqual([0, BLOCK.length]);
    });

    it("stays when words are chosen elsewhere and a second cursor is at its edge", async () => {
        const text = `${BLOCK}\n\nend`;
        const note = await open(text);
        const { view } = note.editor;
        const end = EditorSelection.range(text.length - 3, text.length);
        view.dispatch({ selection: EditorSelection.create([end, EditorSelection.cursor(0)], 0) });
        expect(view.state.selection.ranges).toHaveLength(2);
        note.key("Delete");

        expect(note.text()).toBe(text);
    });

    it("goes with the text around it that is chosen", async () => {
        const note = await open();
        note.select(0, TO + 2);
        note.key("Delete");

        expect(note.text()).toBe("end");
    });

    it("is chosen by an arrow from the line beside it, and left by the next", async () => {
        const note = await open();
        note.select(4);
        note.key("ArrowDown");
        expect(chosen(note)).toEqual([FROM, TO]);
        note.key("ArrowDown");
        expect(chosen(note)).toEqual([TO + 1, TO + 1]);
        note.key("ArrowUp");
        expect(chosen(note)).toEqual([FROM, TO]);
        note.key("ArrowUp");
        expect(chosen(note)).toEqual([4, 4]);
    });

    it("leaves a block at the start and at the end of a note", async () => {
        const note = await open(BLOCK);
        note.key("ArrowDown");
        expect(chosen(note)).toEqual([0, BLOCK.length]);
        note.key("ArrowDown");
        expect(chosen(note)).toEqual([BLOCK.length, BLOCK.length]);
        expect(drawn(note)).not.toBeNull();
    });

    it("shows its text when a part of it is found", async () => {
        const note = await open();
        const at = NOTE.indexOf("Beds");
        note.select(at, at + 4);

        expect(drawn(note)).toBeNull();
    });

    it("stays drawn in a longer selection", async () => {
        const note = await open();
        note.select(0, NOTE.length);

        expect(drawn(note)).not.toBeNull();
    });

    it("stays text while it is typed, until the caret leaves", async () => {
        const note = await open("top\n\n\n\nend");
        note.select(5);
        for (const letter of "<p>Rain</p>") note.type(letter);
        expect(note.text()).toBe("top\n\n<p>Rain</p>\n\nend");
        expect(drawn(note)).toBeNull();

        note.select(0);
        expect(drawn(note)!.textContent).toContain("Rain");
    });

    it("shows its text at the caret where the marks show", async () => {
        const note = await open(NOTE, { showMarks: true });
        expect(drawn(note)).not.toBeNull();
        note.select(FROM);
        expect(drawn(note)).toBeNull();
        note.select(0);
        expect(drawn(note)).not.toBeNull();
    });

    it("has no button and cannot go in a note that is only read", async () => {
        const api = new FakeApi();
        const read = api.openDocument.bind(api);
        api.openDocument = async (...given) => ({
            ...(await read(...given)),
            read_only: "made up" as never,
        });
        const note = await open(NOTE, {}, api);

        expect(drawn(note)!.querySelector("button")).toBeNull();
        press(drawn(note)!);
        note.key("Delete");
        expect(note.text()).toBe(NOTE);
    });

    it("stays drawn in a note that is only read, also where the marks show", async () => {
        const api = new FakeApi();
        const read = api.openDocument.bind(api);
        api.openDocument = async (...given) => ({
            ...(await read(...given)),
            read_only: "made up" as never,
        });
        const note = await open(NOTE, { showMarks: true }, api);
        note.select(FROM);

        expect(drawn(note)).not.toBeNull();
    });

    it("follows a change from the disk, drawn and as text", async () => {
        const note = await open();
        const fromDisk = async (text: string) => {
            note.api.changeOnDisk(FakeApi.REPO_ID, OpenNote.PATH, text);
            await note.editor.changedOnDisk([OpenNote.PATH], "Sync");
        };
        await fromDisk(NOTE.replace("Beds", "Paths"));
        expect(drawn(note)!.querySelector("strong")!.textContent).toBe("Paths");

        drawn(note)!.querySelector<HTMLElement>("button")!.click();
        expect(drawn(note)).toBeNull();
        const text = `more\n${NOTE.replace("Beds", "Paths")}`;
        await fromDisk(text);
        expect(drawn(note)).toBeNull();
        expect(note.text()).toBe(text);
        note.select(0);
        expect(drawn(note)).not.toBeNull();
    });

    it("gives its text to a copy", async () => {
        const note = await open();
        press(drawn(note)!);
        let copied = "";
        const event = new Event("copy", { bubbles: true, cancelable: true });
        Object.assign(event, {
            clipboardData: {
                clearData: () => {},
                setData: (kind: string, text: string) => {
                    if (kind === "text/plain") copied = text;
                },
            },
        });
        content(note).dispatchEvent(event);

        expect(copied).toBe(BLOCK);
    });

    it("opens a link in it", async () => {
        const opened: string[] = [];
        const note = await open('<p><a href="https://a.example/x">a</a></p>\n\nend', {
            host: {
                openNote: () => {},
                openFile: () => {},
                openWeb: (address) => opened.push(address),
            },
        });
        press(content(note).querySelector(".cm-link")!);

        await vi.waitFor(() => expect(opened).toEqual(["https://a.example/x"]));
        expect(chosen(note)).toEqual([0, 0]);
    });
});

describe("what stays text", () => {
    it.each([
        ["an element with no end", "<details>\n<summary>More</summary>"],
        ["a very long block", `<div>\n${"a\n".repeat(2000)}</div>`],
    ])("%s", async (_name, block) => {
        const note = await open(`top\n\n${block}\n\nend`);

        expect(drawn(note)).toBeNull();
        expect(content(note).textContent).toContain(block.split("\n")[0]);
    });

    it.each(["<a>\n**bold**", '<img alt="x">\n**bold**'])(
        "starts no block at a tag with no address: %s",
        async (text) => {
            const note = await open(`${text}\n\nend`);

            expect(content(note).textContent).toContain("bold");
            expect(content(note).textContent).not.toContain("**");
        },
    );

    it("keeps words in angle brackets and the format under them", async () => {
        const note = await open("<looking at the camera>\n**bold**");

        expect(content(note).querySelector(".cm-stage")!.textContent).toBe(
            "<looking at the camera>",
        );
        expect(content(note).textContent).toContain("bold");
        expect(content(note).textContent).not.toContain("**");
    });

    it("mutes the tags of a block that cannot be drawn, and not its words", async () => {
        const note = await open('top\n\n<div align="center">\nwords\n\n**bold**\n\n</div>');
        const muted = [...content(note).querySelectorAll(".cm-stage")];

        expect(muted.map((part) => part.textContent)).toEqual(['<div align="center">', "</div>"]);
    });

    it("draws a block again when there is less HTML before it", async () => {
        const big = `<p>${"word ".repeat(19_000)}</p>\n\n`;
        const last = "<p>last</p>";
        const note = await open(`${last}\n\n${big.repeat(6)}${last}`);
        const { state } = note.editor.view;
        const before = HtmlBlock.all(state, HtmlBlock.all(state));
        expect(before.map((block) => block.shows)).toEqual([
            true,
            ...Array(5).fill(true),
            false,
            false,
        ]);

        const shorter = state.update({ changes: { from: 13, to: 13 + big.length } }).state;
        const after = HtmlBlock.all(shorter, before);
        expect(after.map((block) => block.shows)).toEqual(Array(7).fill(true));
    });

    it("formats nothing in a block that shows its text", async () => {
        const note = await open("top\n\n<details>\n**a** [[b]] <kbd>c</kbd>\n\nend");

        expect(content(note).textContent).toContain("**a** [[b]] <kbd>c</kbd>");
        expect(content(note).querySelector(".cm-link, .cm-kbd")).toBeNull();
    });

    it("shows the text in the view of a version", () => {
        const parent = document.body.appendChild(document.createElement("div"));
        const parts = [{ text: NOTE, change: "Same" as const }];
        const view = new VersionView(parent, new FakeApi(), FakeApi.REPO_ID, "a.md", parts);

        expect(parent.textContent).toContain('<div align="center">');
        view.destroy();
    });
});
