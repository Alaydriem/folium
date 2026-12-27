import { describe, expect, it } from "vitest";
import { OpenNote } from "./open";

describe("the format keys with the marks in sight", () => {
    it("make the chosen word bold, and italic", async () => {
        const note = await OpenNote.with("one two three", { showMarks: true });
        note.select(4, 7);
        note.key("b", { ctrlKey: true });
        expect(note.text()).toBe("one **two** three");
        note.key("b", { ctrlKey: true });
        note.key("i", { ctrlKey: true });
        expect(note.text()).toBe("one *two* three");
    });

    it("put the cursor between a new pair when nothing is chosen", async () => {
        const note = await OpenNote.with("one ", { showMarks: true });
        note.select(4);
        note.key("b", { ctrlKey: true });
        expect(note.text()).toBe("one ****");
        expect(note.editor.view.state.selection.main.head).toBe(6);
    });

    it("work after the marks were shown and hidden again", async () => {
        const note = await OpenNote.with("one two");
        note.editor.setShowMarks(true);
        note.editor.setShowMarks(false);
        note.select(4, 7);
        note.key("b", { ctrlKey: true });
        expect(note.text()).toBe("one **two**");
    });
});
