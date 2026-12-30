import { undo } from "@codemirror/commands";
import { languages } from "@codemirror/language-data";
import { EditorState } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";
import { CodeBlock } from "../../js/app/editor/CodeBlock";
import { NoteMarkdown } from "../../js/app/editor/NoteMarkdown";
import { OpenNote } from "./open";

const PLAIN = "Before\n\n```js\na\nb\n```\n\nAfter";

afterEach(() => OpenNote.closeAll());

/** The block around the first place of `find`. */
function blockAt(note: OpenNote, find = "```"): CodeBlock {
    const { state } = note.editor.view;
    return CodeBlock.at(state, state.doc.toString().indexOf(find))!;
}

function selected(note: OpenNote): string {
    const { state } = note.editor.view;
    return state.sliceDoc(state.selection.main.from, state.selection.main.to);
}

function removed(note: OpenNote): string {
    note.editor.view.dispatch(blockAt(note).remove(note.editor.view.state)!);
    return note.text();
}

describe("a block of code", () => {
    it("is found with its language, and only inside it", async () => {
        const note = await OpenNote.with(PLAIN);
        const { state } = note.editor.view;
        const block = CodeBlock.at(state, PLAIN.indexOf("a\nb"))!;
        expect([block.from, block.to, block.closed, block.language]).toEqual([8, 21, true, "js"]);
        expect(CodeBlock.at(state, 2)).toBeNull();
    });

    it("is no block when it is only indented", async () => {
        const note = await OpenNote.with("Text\n\n    a\n");
        expect(CodeBlock.at(note.editor.view.state, 10)).toBeNull();
    });

    it("is the outer one when its code holds a block", async () => {
        await languages.find(({ name }) => name === "Markdown")!.load();
        const text = "````markdown\n```js\na\n```\n````";
        const note = await OpenNote.with(text);
        const block = CodeBlock.at(note.editor.view.state, text.indexOf("a\n"))!;
        expect([block.from, block.to, block.language]).toEqual([0, text.length, "markdown"]);
    });

    it.each([
        ["an indented block", "  ```\n  a\n    b\n c\nd\n\n  ```", "a\n  b\nc\nd\n"],
        ["a quote with an indented block", ">   ```\n>   a\n>   ```", "a"],
        [
            "a Python block in a list, indented further than the list",
            "- step\n\n    ```python\n    def water():\n        pass\n    ```",
            "def water():\n    pass",
        ],
        ["a block in a quote in a list", "- one\n\n  >  ```\n  >  a\n  >  ```", "a"],
        [
            "a block in a list with a tab behind its mark",
            "-\titem\n\n    ```\n    a\n      b\n    ```",
            "a\n  b",
        ],
    ])("gives the code of %s", async (_, text, code) => {
        const note = await OpenNote.with(text);
        expect(blockAt(note).text(note.editor.view.state)).toBe(code);
    });

    it("selects its code without the marks", async () => {
        const note = await OpenNote.with(PLAIN);
        note.editor.view.dispatch(blockAt(note).select(note.editor.view.state)!);
        expect(selected(note)).toBe("a\nb");
    });

    it.each([
        ["a quote", "> ```js\n> a\n> b\n> ```", "a\nb"],
        ["a quote with an empty line", "> ```\n> a\n>\n> b\n> ```", "a\n\nb"],
        ["a list", "- ```\n  a\n    b\n  ```", "a\n  b"],
        ["empty lines at its ends", "```\n\na\n\n```", "\na\n"],
        ["one empty line", "```\n\n```", ""],
    ])("gives the code alone in %s", async (_, text, code) => {
        const note = await OpenNote.with(text);
        expect(blockAt(note).text(note.editor.view.state)).toBe(code);
    });

    it("is removed with one empty line, and one undo brings it back", async () => {
        const note = await OpenNote.with(PLAIN);
        expect(removed(note)).toBe("Before\n\nAfter");
        undo(note.editor.view);
        expect(note.text()).toBe(PLAIN);
    });

    it.each([
        ["at the end of the note", "Before\n\n```\na\n```", "Before\n"],
        ["at the start of the note", "```\na\n```\nAfter", "After"],
        ["between lines of text", "Before\n```\na\n```\nAfter", "Before\nAfter"],
        ["in a quote", "> one\n>\n> ```\n> a\n> ```\n>\n> two", "> one\n>\n> two"],
        ["at the end of a quote", "> one\n>\n> ```\n> a\n> ```\n\nAfter", "> one\n\nAfter"],
        ["in a list", "- one\n\n  ```\n  a\n  ```\n- two", "- one\n\n- two"],
        ["behind the mark of a list", "- one\n- ```\n  a\n  ```\n- two", "- one\n- \n- two"],
        ["with no line of code", "Before\n```\n```\nAfter", "Before\nAfter"],
    ])("is removed %s and leaves the rest", async (_, text, left) => {
        const note = await OpenNote.with(text);
        expect(removed(note)).toBe(left);
    });

    it.each([
        ["to the first empty line", "Before\n\n```\na\nb\n\nAfter", "Before\n\nAfter"],
        ["to the end of the note", "Before\n\n```\na", "Before\n"],
        ["with no code", "Before\n\n```", "Before\n"],
        ["in a list", "- ```\n  a\n\n  b", "- \n\n  b"],
    ])("is removed %s when it has no closing marks", async (_, text, left) => {
        const note = await OpenNote.with(text);
        expect(blockAt(note).closed).toBe(false);
        expect(removed(note)).toBe(left);
    });

    it("is not removed from a note that is only read", () => {
        const state = EditorState.create({
            doc: PLAIN,
            extensions: [EditorState.readOnly.of(true), NoteMarkdown.extension()],
        });
        const block = CodeBlock.at(state, PLAIN.indexOf("```"))!;
        expect(block.remove(state)).toBeNull();
        expect(block.select(state)).not.toBeNull();
    });

    it("has no code when it has no line of code", async () => {
        const note = await OpenNote.with("```\n```");
        expect(blockAt(note).code()).toBeNull();
        expect(blockAt(note).select(note.editor.view.state)).toBeNull();
    });
});

describe("Ctrl+A", () => {
    const all = (note: OpenNote) => note.key("a", { ctrlKey: true });

    it("selects the code of the block, and then the whole note", async () => {
        const note = await OpenNote.with(PLAIN);
        note.select(PLAIN.indexOf("b\n"));
        all(note);
        expect(selected(note)).toBe("a\nb");
        all(note);
        expect(selected(note)).toBe(PLAIN);
    });

    it.each([
        ["outside a block", 2, 2],
        ["on the line of a mark", 9, 9],
        ["with a selection that leaves the block", 14, PLAIN.length],
    ])("selects the whole note at once %s", async (_, anchor, head) => {
        const note = await OpenNote.with(PLAIN);
        note.select(anchor, head);
        all(note);
        expect(selected(note)).toBe(PLAIN);
    });
});
