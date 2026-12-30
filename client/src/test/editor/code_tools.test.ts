import { undo } from "@codemirror/commands";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Overlays } from "../../js/app/overlay/Overlays";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";

const PLAIN = "Before\n\n```js\na\nb\n```\n\nAfter";
const OPEN = "Before\n\n```js\na\nb";
const MOVE = "Move this code block";
const COPY = "Copy this code";
const DELETE = "Delete this code block";

afterEach(() => OpenNote.closeAll());

/** A note with the focus and the cursor before `find`. */
async function open(text = PLAIN, find = "b", api = new FakeApi()) {
    const show = vi.fn();
    const overlays = { toast: { show } } as unknown as Overlays;
    const note = await OpenNote.with(text, { overlays }, api);
    note.focus();
    note.select(text.indexOf(find));
    return { note, show };
}

async function onlyRead(text = PLAIN) {
    const api = new FakeApi();
    const opened = api.openDocument.bind(api);
    api.openDocument = async (repo, path) => ({
        ...(await opened(repo, path)),
        read_only: "This note cannot be changed.",
    });
    return open(text, "b", api);
}

const lines = (note: OpenNote) => [
    ...note.editor.view.contentDOM.querySelectorAll<HTMLElement>(".cm-line"),
];

const first = (note: OpenNote) => note.editor.view.contentDOM.querySelector(".cm-codeblock-first")!;

const row = (note: OpenNote) =>
    note.editor.view.contentDOM.querySelector<HTMLElement>(".cm-code-tools")!;

const button = (note: OpenNote, label: string) =>
    row(note).querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);

function selected(note: OpenNote): string {
    const { state } = note.editor.view;
    return state.sliceDoc(state.selection.main.from, state.selection.main.to);
}

function clipboard() {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    return writeText;
}

describe("the row at the top of a block of code", () => {
    it("shows the language and no marks while the cursor is in the code", async () => {
        const { note } = await open();
        expect(first(note).textContent).toBe("js");
        expect(note.editor.view.contentDOM.textContent).not.toContain("```");
        expect(note.text()).toBe(PLAIN);
    });

    it.each([
        ["opening", "```js", "```js"],
        ["closing", "```\n\nAfter", "```"],
    ])("shows the %s mark while the cursor is on its line", async (_, find, shown) => {
        const { note } = await open(PLAIN, find);
        const texts = lines(note).map((line) => line.textContent);
        expect(texts.filter((text) => text?.includes("```"))).toEqual([shown]);
    });

    it("is on the first line, and is on only with the cursor in the block", async () => {
        const { note } = await open();
        expect(row(note).closest(".cm-line")).toBe(first(note));
        expect(row(note).classList).toContain("cm-code-tools-on");
        note.select(0);
        expect(row(note).classList).not.toContain("cm-code-tools-on");
        expect(first(note).textContent).toBe("js");
    });

    it("is on while the pointer is over a line of the block", async () => {
        const { note } = await open(PLAIN, "Before");
        const over = (line: HTMLElement) =>
            line.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        over(lines(note).find((line) => line.textContent === "b")!);
        expect(row(note).classList).toContain("cm-code-tools-over");
        over(lines(note)[0]);
        expect(row(note).classList).not.toContain("cm-code-tools-over");
    });

    it("copies the code, selects it and says so", async () => {
        const writeText = clipboard();
        const { note, show } = await open();
        button(note, COPY)!.click();
        expect(writeText).toHaveBeenCalledExactlyOnceWith("a\nb");
        expect(selected(note)).toBe("a\nb");
        expect(note.text()).toBe(PLAIN);
        await vi.waitFor(() => expect(show).toHaveBeenCalledExactlyOnceWith("Code copied"));
    });

    it("deletes the block, and one undo brings it back", async () => {
        const { note } = await open();
        button(note, DELETE)!.click();
        expect(note.text()).toBe("Before\n\nAfter");
        undo(note.editor.view);
        expect(note.text()).toBe(PLAIN);
    });

    it("deletes a block with no closing marks, and leaves the text below it", async () => {
        const { note } = await open(`${OPEN}\n\nAfter`);
        button(note, DELETE)!.click();
        expect(note.text()).toBe("Before\n\nAfter");
    });

    it("has only icons, each with its words", async () => {
        const { note } = await open();
        const buttons = [...row(note).querySelectorAll("button")];
        expect(buttons.map((one) => one.title)).toEqual([MOVE, COPY, DELETE]);
        expect(buttons.map((one) => one.querySelectorAll("svg path").length)).toEqual([1, 1, 1]);
    });

    it("has the same narrow edge above and below code with no language", async () => {
        const edges = (note: OpenNote) =>
            lines(note).flatMap((line, at) =>
                line.classList.contains("cm-codeblock-edge") ? [at] : [],
            );
        const { note } = await open("```\na\n```\n\nAfter", "After");
        expect(edges(note)).toEqual([0, 2]);
        // The marks need a whole line while they show.
        note.select(1);
        expect(edges(note)).toEqual([2]);
        const named = await open(PLAIN, "After");
        expect(edges(named.note)).toEqual([5]);
    });

    it("has room below the code when there is no line of closing marks", async () => {
        const last = async (text: string) => {
            const { note } = await open(text, "```");
            return note.editor.view.contentDOM.querySelector(".cm-codeblock-last")!.classList;
        };
        expect(await last(OPEN)).toContain("cm-codeblock-open");
        expect(await last(PLAIN)).not.toContain("cm-codeblock-open");
        expect(await last("```")).not.toContain("cm-codeblock-open");
    });

    it("has only Copy in a note that is only read", async () => {
        const { note } = await onlyRead();
        expect(button(note, MOVE)).toBeNull();
        expect(button(note, COPY)).not.toBeNull();
        expect(button(note, DELETE)).toBeNull();
    });

    // A background of the line itself would lie over the selection that the editor draws. The
    // page of the test has no layout, so the rules of the style are read.
    it("draws the ground of the block below the selection", async () => {
        await open();
        const css = [...document.querySelectorAll("style")]
            .map((style) => style.textContent)
            .join();
        const rule = (selector: string) =>
            [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
                .filter(([, names]) => names.trim().endsWith(selector))
                .map(([, , body]) => body)
                .join();
        expect(rule(" .cm-codeblock")).toContain("font-family");
        expect(rule(" .cm-codeblock")).not.toContain("background");
        expect(rule(" .cm-codeblock::after")).toContain("var(--color-base)");
        expect(rule(" .cm-codeblock::after")).toContain("z-index: -2");
    });

    it("has no spell check on code, and keeps it on the text around", async () => {
        const { note } = await open("Water `bed()` now.\n\n```js\nb\n```", "b\n");
        const checked = lines(note).map((line) => line.getAttribute("spellcheck"));
        expect(checked).toEqual([null, null, "false", "false", "false"]);
        const inline = note.editor.view.contentDOM.querySelector(".cm-inline-code")!;
        expect(inline.getAttribute("spellcheck")).toBe("false");
        expect(note.editor.view.contentDOM.getAttribute("spellcheck")).toBe("true");
    });

    it("gives the room of the row only to a block with marks", async () => {
        const { note } = await open("Text\n\n    a\n    b\n\n```\nc\n```", "Text");
        const firsts = note.editor.view.contentDOM.querySelectorAll(".cm-codeblock-first");
        expect([...firsts].map((line) => line.classList.contains("cm-codeblock-fenced"))).toEqual([
            false,
            true,
        ]);
        const css = [...document.querySelectorAll("style")]
            .map((style) => style.textContent)
            .join();
        const padded = [...css.matchAll(/([^{}]+)\{[^{}]*padding-top[^{}]*\}/g)].map(([, names]) =>
            names.trim(),
        );
        expect(padded.filter((name) => name.endsWith(" .cm-codeblock-first"))).toEqual([]);
        expect(padded.some((name) => name.endsWith(" .cm-codeblock-fenced"))).toBe(true);
    });

    it.each([MOVE, COPY, DELETE])("does not take the focus with a press on %s", async (name) => {
        const { note } = await open();
        for (const type of ["pointerdown", "mousedown"]) {
            const press = new MouseEvent(type, { bubbles: true, cancelable: true });
            button(note, name)!.dispatchEvent(press);
            expect(press.defaultPrevented).toBe(true);
        }
        expect(note.text()).toBe(PLAIN);
    });
});
