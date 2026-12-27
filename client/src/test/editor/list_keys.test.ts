import { describe, expect, it } from "vitest";
import { OpenNote } from "./open";

describe("the keys at a hidden list mark", () => {
    async function at(text: string): Promise<OpenNote> {
        const note = await OpenNote.with(text.replace("|", ""));
        note.focus();
        note.select(text.indexOf("|"));
        return note;
    }

    function state(note: OpenNote): string {
        const { head } = note.editor.view.state.selection.main;
        return `${note.text().slice(0, head)}|${note.text().slice(head)}`;
    }

    it.each([
        ["ArrowLeft", "one\n- [ ] |glue", "one|\n- [ ] glue"],
        ["ArrowLeft", "one\n  - |glue", "one|\n  - glue"],
        ["ArrowLeft", "- [ ] |glue", "- [ ] |glue"],
        ["ArrowLeft", "1. [ ] |glue", "1. |[ ] glue"],
        ["ArrowRight", "1. |[ ] glue", "1. [ ] |glue"],
        ["ArrowRight", "one|\n- [x] glue", "one\n- [x] |glue"],
        ["Home", "one\n- [ ] |glue", "one\n- [ ] |glue"],
        ["Backspace", "- [ ] one\n- [ ] |glue", "- [ ] one\n|glue"],
        ["Backspace", "- one\n- |glue", "- one\n|glue"],
        ["Backspace", "- one\n  - |glue", "- one\n- |glue"],
        ["Backspace", "- one\n- gl|ue", "- one\n- g|ue"],
        ["Enter", "- [ ] one|", "- [ ] one\n- [ ] |"],
        ["Enter", "- [ ] one\n- [ ] |", "- [ ] one\n|"],
    ])("%s in %j", async (key, before, after) => {
        const note = await at(before);
        note.key(key);
        expect(state(note)).toBe(after);
    });

    it("puts the caret after the mark when a click lands before it", async () => {
        const note = await at("one|\n- [ ] glue");
        note.editor.view.dispatch({ selection: { anchor: 4 }, userEvent: "select.pointer" });
        expect(state(note)).toBe("one\n- [ ] |glue");
    });

    it("leaves a list mark in a code block alone", async () => {
        const note = await at("```\n- |glue\n```");
        note.key("ArrowLeft");
        expect(state(note)).toBe("```\n-| glue\n```");
    });

    it("keeps Tab for the level of an item", async () => {
        const note = await at("- one\n- |glue");
        note.key("Tab");
        expect(state(note)).toBe("- one\n  - |glue");
    });
});
