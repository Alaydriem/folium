import { afterEach, describe, expect, it } from "vitest";
import { OpenNote } from "./open";
import { Table } from "./table_page";

// What a keyboard reads to decide how it helps.
const HELP = { autocorrect: "on", autocapitalize: "sentences", spellcheck: "true" };

describe("typing help in a note", () => {
    afterEach(() => OpenNote.closeAll());

    it("a_note_lets_the_keyboard_help", async () => {
        const note = await OpenNote.with("The beds by the wall");
        const text = note.editor.view.contentDOM;
        for (const [name, value] of Object.entries(HELP)) {
            expect(text).toHaveAttribute(name, value);
        }
    });

    it("a_table_cell_lets_the_keyboard_help", async () => {
        const table = await Table.with();
        table.click(1, 0);
        for (const [name, value] of Object.entries(HELP)) {
            expect(table.field).toHaveAttribute(name, value);
        }
    });
});
