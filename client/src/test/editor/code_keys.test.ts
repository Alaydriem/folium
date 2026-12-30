import { undo } from "@codemirror/commands";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { OpenNote } from "./open";

afterEach(() => OpenNote.closeAll());

/** A note with the cursor at the "|" of the text. */
async function at(marked: string): Promise<OpenNote> {
    const note = await OpenNote.with(marked.replace("|", ""));
    note.focus();
    note.select(marked.indexOf("|"));
    return note;
}

function shown(note: OpenNote): string {
    const { head } = note.editor.view.state.selection.main;
    return `${note.text().slice(0, head)}|${note.text().slice(head)}`;
}

function press(note: OpenNote, key: string): void {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    runScopeHandlers(note.editor.view, event, "editor");
}

function type(note: OpenNote, text: string): void {
    const { view } = note.editor;
    const { head } = view.state.selection.main;
    const insert = () => view.state.update({ changes: { from: head, insert: text } });
    const taken = view.state
        .facet(EditorView.inputHandler)
        .some((handler) => handler(view, head, head, text, insert));
    if (!taken) view.dispatch(insert());
}

describe("Enter behind the opening marks", () => {
    it.each([
        ["at the end of a note", "```js|", "```js\n|\n```"],
        ["above other text", "```|\nAfter", "```\n|\n```\nAfter"],
        ["above another block", "```|\n\n```\na\n```", "```\n|\n```\n\n```\na\n```"],
        ["with other marks", "~~~~|", "~~~~\n|\n~~~~"],
        ["in a list", "- ```|", "- ```\n  |\n  ```"],
        ["in a quote", "> ```|", "> ```\n> |\n> ```"],
    ])("adds the closing marks %s", async (_, before, after) => {
        const note = await at(before);
        press(note, "Enter");
        expect(shown(note)).toBe(after);
    });

    it("adds no marks to a block that has them", async () => {
        const note = await at("```js|\na\n```");
        press(note, "Enter");
        expect(shown(note)).toBe("```js\n|\na\n```");
    });

    it("adds no marks behind closing ones", async () => {
        const note = await at("```\na\n```|");
        press(note, "Enter");
        expect(shown(note)).toBe("```\na\n```\n|");
    });
});

describe("closing marks that are typed", () => {
    it("take the place of the ones that are there", async () => {
        const note = await at("```\na\n``|\n```\nAfter");
        type(note, "`");
        expect(shown(note)).toBe("```\na\n```|\nAfter");
    });

    it("stay in a block that has more code below", async () => {
        const note = await at("```\n``|\na\n```");
        type(note, "`");
        expect(note.text()).toBe("```\n```\na\n```");
    });
});

describe("Backspace at the start of the code", () => {
    it("takes an empty block away, and one undo brings it back", async () => {
        const note = await at("Before\n\n```js\n|\n```\n\nAfter");
        press(note, "Backspace");
        expect(note.text()).toBe("Before\n\nAfter");
        undo(note.editor.view);
        expect(note.text()).toBe("Before\n\n```js\n\n```\n\nAfter");
    });

    it.each([
        ["with closing marks", "Before\n```js\n|a\nb\n```\nAfter", "Before\n|a\nb\nAfter"],
        ["without them", "```\n|a\n\nAfter", "|a\n\nAfter"],
    ])("takes only the marks of a block %s", async (_, before, after) => {
        const note = await at(before);
        press(note, "Backspace");
        expect(shown(note)).toBe(after);
    });

    it("deletes one character anywhere else in the code", async () => {
        const note = await at("```\nab|\n```");
        press(note, "Backspace");
        expect(shown(note)).toBe("```\na|\n```");
    });
});
