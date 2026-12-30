import { undo } from "@codemirror/commands";
import { afterEach, describe, expect, it } from "vitest";
import { BlockMove } from "../../js/app/editor/BlockMove";
import { CodeBlock } from "../../js/app/editor/CodeBlock";
import { OpenNote } from "./open";

const CODE = "```js\na\n\nb\n```";
const PICTURE = "![[leaf.png]]";

afterEach(() => OpenNote.closeAll());

/** Moves the code around `find`, or the picture on that line, under the line with `under`. */
async function move(text: string, find: string, under: string | null): Promise<OpenNote> {
    const note = await OpenNote.with(text);
    const { view } = note.editor;
    const { doc } = view.state;
    const at = text.indexOf(find);
    const block = CodeBlock.at(view.state, at);
    const moved = block
        ? BlockMove.code(view.state, block)!
        : BlockMove.embed(view.state, doc.lineAt(at).number)!;
    const above = under === null ? 0 : doc.lineAt(text.indexOf(under)).number;
    const change = moved.to(view.state, above);
    if (change) view.dispatch(change);
    return note;
}

describe("a block that moves", () => {
    it.each([
        ["down", `One\n\n${CODE}\n\nTwo\n\nEnd`, "Two", `One\n\nTwo\n\n${CODE}\n\nEnd`],
        ["to the end", `One\n\n${CODE}\n\nTwo`, "Two", `One\n\nTwo\n\n${CODE}`],
        ["up", `One\n\nTwo\n\n${CODE}\n\nEnd`, "One", `One\n\n${CODE}\n\nTwo\n\nEnd`],
        ["to the top", `One\n\n${CODE}\n\nEnd`, null, `${CODE}\n\nOne\n\nEnd`],
        ["into tight text", `${CODE}\n\nOne\nTwo`, "One", `One\n\n${CODE}\n\nTwo`],
    ])("goes %s with one empty line on each side", async (_, text, under, wanted) => {
        const note = await move(text, "a\n", under);
        expect(note.text()).toBe(wanted);
        undo(note.editor.view);
        expect(note.text()).toBe(text);
    });

    it("leaves a list and a quote as plain code", async () => {
        const listed = await move("- Bed\n\n    ```js\n    a\n      b\n    ```\n\nEnd", "a", "End");
        expect(listed.text()).toContain("End\n\n```js\na\n  b\n```");
        const quoted = await move("> ```\n> a\n> ```\n\nEnd", "a", "End");
        expect(quoted.text()).toBe("End\n\n```\na\n```");
    });

    it("gets its closing marks, and takes no text along", async () => {
        const note = await move("One\n\nTwo\n\n```\na\n\nEnd", "a\n", "One");
        expect(note.text()).toBe("One\n\n```\na\n```\n\nTwo\n\nEnd");
    });

    it("has the cursor in it, and a picture is selected", async () => {
        const chosen = ({ editor }: OpenNote) => editor.view.state.selection.main;
        const code = await move(`One\n\n${CODE}`, "a\n", null);
        expect(chosen(code)).toMatchObject({ from: 6, to: 6 });
        const picture = await move(`One\n${PICTURE}\nTwo`, PICTURE, "Two");
        expect(picture.text()).toBe(`One\nTwo\n${PICTURE}`);
        expect(chosen(picture)).toMatchObject({ from: 8, to: 8 + PICTURE.length });
    });

    it("does not become a row of a table", async () => {
        const table = "| Bed | Plant |\n| --- | --- |\n| 1 | Mint |";
        const note = await move(`${PICTURE}\nOne\n\n${table}`, PICTURE, "| 1 |");
        expect(note.text()).toBe(`One\n\n${table}\n\n${PICTURE}`);
    });

    it.each(["One", "a\n", "```\n\nTwo"])("stays beside itself, under %j", async (under) => {
        const text = `One\n\n${CODE}\n\nTwo`;
        expect((await move(text, "a\n", under)).text()).toBe(text);
    });
});

describe("the lines that stay together", () => {
    it.each([
        ["code", `One\n\n${CODE}`, "b\n", [3, 7]],
        ["a table", "One\n\n| A |\n| --- |\n| b |", "| b |", [3, 5]],
        ["one line of text", "One\nTwo", "Two", [2, 2]],
        ["the fields of a note", "---\ntags: bed\n---\nOne", "tags", [0, 3]],
    ])("are those of %s", async (_, text, find, [first, last]) => {
        const { state } = (await OpenNote.with(text)).editor.view;
        const { number } = state.doc.lineAt(text.indexOf(find));
        expect(BlockMove.together(state, number)).toEqual({ first, last });
    });
});
