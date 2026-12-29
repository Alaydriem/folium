import { beforeEach, describe, expect, it, vi } from "vitest";
import { InsertChoice } from "../../js/app/editor/InsertChoice";
import type { PickerChoice } from "../../js/app/search/PickerChoice";
import type { SearchHit } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";

function hit(insert: string, embed: boolean): PickerChoice {
    return { kind: "hit", embed, hit: { insert, path: "x" } as SearchHit };
}

const PAGE = hit("[[Bed map.html]]", true);
const NOTE = hit("[[Thyme]]", false);

// `|` in the text marks the cursor.
async function put(marked: string, choice: PickerChoice, typed = false) {
    document.body.replaceChildren();
    const note = await OpenNote.with(marked.replace("|", ""));
    note.select(marked.indexOf("|"));
    const { view } = note.editor;
    const at = typed ? InsertChoice.typed(view.state) : InsertChoice.cursor(view.state);
    InsertChoice.write(view, at, choice);
    const head = view.state.selection.main.head;
    return `${note.text().slice(0, head)}|${note.text().slice(head)}`;
}

describe("a choice of the picker in the note", () => {
    beforeEach(() => document.body.replaceChildren());

    it("puts a link inside a sentence at the cursor", async () => {
        expect(await put("See | today.", NOTE)).toBe("See [[Thyme]]| today.");
    });

    it("puts a page on a line of its own under text, with the cursor below", async () => {
        expect(await put("See the map:|", PAGE)).toBe("See the map:\n![[Bed map.html]]\n|");
        expect(await put("one|\ntwo", PAGE)).toBe("one\n![[Bed map.html]]\n|\ntwo");
    });

    it("takes an empty line for a page", async () => {
        expect(await put("one\n|\ntwo", PAGE)).toBe("one\n![[Bed map.html]]\n|\ntwo");
        expect(await put("|", PAGE)).toBe("![[Bed map.html]]\n|");
    });

    it("puts a page under a list item", async () => {
        expect(await put("- one|\n- two", PAGE)).toBe("- one\n![[Bed map.html]]\n|\n- two");
    });

    it("adds only a link in a cell of a table", async () => {
        const table = "| a | b |\n| - | - |\n| one | two |";
        const marked = table.replace("one", "one #");
        document.body.replaceChildren();
        const note = await OpenNote.with(marked.replace("#", ""));
        note.select(marked.indexOf("#"));
        const { view } = note.editor;
        InsertChoice.write(view, InsertChoice.cursor(view.state), PAGE);
        expect(note.text()).toBe(marked.replace("#", "[[Bed map.html]]"));
    });

    it("writes the name of a new note as a link", async () => {
        expect(await put("See |", { kind: "new", name: "Saffron" })).toBe("See [[Saffron]]|");
    });

    it("takes the place of the typed words and their closing brackets", async () => {
        expect(await put("See [[beds| thy", NOTE, true)).toBe("See [[Thyme]]| thy");
        expect(await put("See [[beds|]] now", NOTE, true)).toBe("See [[Thyme]]| now");
    });

    it("replaces nothing after an old [[ with no end", async () => {
        const note = await OpenNote.with("See [[beds and more");
        note.select(19);
        const { view } = note.editor;
        InsertChoice.write(view, InsertChoice.target(view.state, NOTE), NOTE);
        expect(note.text()).toBe("See [[beds and more[[Thyme]]");
    });

    it("brings a link at the end of the note into view, unless the cursor stays", async () => {
        const note = await OpenNote.with("Water");
        const { view } = note.editor;
        const sent = vi.spyOn(view, "dispatch");
        InsertChoice.write(view, InsertChoice.end(view.state), NOTE);
        expect(sent.mock.lastCall![0]).toMatchObject({ scrollIntoView: true });
        InsertChoice.write(view, InsertChoice.end(view.state), NOTE, undefined, true);
        expect(sent.mock.lastCall![0]).not.toHaveProperty("scrollIntoView");
    });

    it("goes to the moved place of the cursor when the note changed meanwhile", async () => {
        const note = await OpenNote.with("Water\nSee ");
        note.select(10);
        note.api.changeOnDisk(FakeApi.REPO_ID, OpenNote.PATH, "New first line\nWater\nSee ");
        await note.editor.changedOnDisk([OpenNote.PATH], "Sync");
        const { view } = note.editor;
        InsertChoice.write(view, InsertChoice.cursor(view.state), NOTE);
        expect(note.text()).toBe("New first line\nWater\nSee [[Thyme]]");
    });
});
