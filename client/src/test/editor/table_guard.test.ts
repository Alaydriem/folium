import { undo } from "@codemirror/commands";
import { EditorSelection } from "@codemirror/state";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneEdit } from "../../components/phone/PhoneEdit";
import { InlineFormat } from "../../js/app/editor/InlineFormat";
import { LineStyle } from "../../js/app/editor/LineStyle";
import { LinkFormat } from "../../js/app/editor/LinkFormat";
import { NOTE, TABLE, Table } from "./table_page";

const WIDTHS = "<!--octarine-table-cols:[1,2]-->";
const WIDE = `Beds\n\n${WIDTHS}\n${TABLE}\n\nEnd`;

// Where the table of `NOTE` starts and ends.
const FROM = NOTE.indexOf("| Plant");
const END = FROM + TABLE.length;

describe("a command beside an open cell", () => {
    const tools = [
        ["List", PhoneEdit.list],
        ["Check box", PhoneEdit.check],
        ["Bold", (view) => InlineFormat.toggle(view, "bold")],
        ["Link key", LinkFormat.make],
        ["Quote", (view) => LineStyle.set(view, "quote")],
    ] as const satisfies [string, (view: Parameters<typeof PhoneEdit.list>[0]) => unknown][];

    for (const [name, run] of tools) {
        it(`leaves the table as it is: ${name}`, async () => {
            for (const text of [NOTE, WIDE]) {
                for (const showMarks of [false, true]) {
                    const table = await Table.with(text, { showMarks });
                    table.click(1, 0);
                    // As a path does that reaches the note and not the field.
                    run(table.note.editor.view);
                    expect(table.text(), `${showMarks}`).toBe(text);
                }
            }
        });
    }

    it("never changes the line of widths, also with all of the note chosen", async () => {
        const table = await Table.with(WIDE);
        table.note.select(0, WIDE.length);
        LineStyle.set(table.note.editor.view, "list");
        expect(table.text()).toContain(`\n${WIDTHS}\n`);
    });

    it("keeps a link on the empty line under a table apart from it", async () => {
        const table = await Table.with();
        table.note.select(END + 1);
        LinkFormat.make(table.note.editor.view);
        expect(table.text()).toBe(NOTE.replace("\n\nEnd", "\n\n[[]]\nEnd"));
        undo(table.note.editor.view);
        expect(table.text()).toBe(NOTE);
    });
});

describe("the empty line beside a table", () => {
    // Deletes as a keyboard of a phone or a menu does, with no key.
    const remove = (table: Table, from: number, to: number, userEvent: string) =>
        table.note.editor.view.dispatch({ changes: { from, to }, userEvent });

    it("stays for Backspace at the start of the paragraph under it", async () => {
        const table = await Table.with();
        table.note.select(NOTE.indexOf("End"));
        table.note.key("Backspace");
        expect(table.text()).toBe(NOTE);
        expect(table.head()).toBe(END + 1);
    });

    it("stays for Delete on it", async () => {
        const table = await Table.with();
        table.note.select(END + 1);
        table.note.key("Delete");
        expect(table.text()).toBe(NOTE);
    });

    it("stays for Backspace on it, which opens the last cell", async () => {
        const table = await Table.with();
        table.note.select(END + 1);
        table.note.key("Backspace");
        expect(table.text()).toBe(NOTE);
        expect(table.at()).toEqual([2, 1]);
    });

    it("stays for a phone keyboard and for a cut", async () => {
        const table = await Table.with();
        table.note.select(NOTE.indexOf("End"));
        remove(table, END + 1, END + 2, "delete.backward");
        expect(table.text()).toBe(NOTE);
        table.note.select(END, END + 2);
        remove(table, END, END + 2, "delete.cut");
        expect(table.text()).toBe(NOTE);
    });

    it("stays when chosen text with the line end is deleted", async () => {
        for (const [anchor, head, wanted] of [
            [END, END + 2, NOTE],
            [END + 1, END + 3, NOTE.replace("End", "nd")],
            [END, END + 4, NOTE.replace("End", "d")],
        ] as const) {
            const table = await Table.with();
            table.note.select(anchor, head);
            table.note.key("Delete");
            expect(table.text()).toBe(wanted);
            expect(table.cell(2, 1).textContent).toBe("South");
            undo(table.note.editor.view);
            expect(table.text()).toBe(NOTE);
        }
    });

    it("stays when words are typed over the line end", async () => {
        const table = await Table.with();
        table.note.select(END, END + 2);
        table.note.type("x");
        expect(table.text()).toBe(NOTE.replace("End", "xEnd"));
        expect(table.head()).toBe(table.text().indexOf("End"));
        undo(table.note.editor.view);
        expect(table.text()).toBe(NOTE);
    });

    it("goes when more than one is there, and one stays", async () => {
        const two = NOTE.replace("\n\nEnd", "\n\n\nEnd");
        for (const [at, key] of [
            [two.indexOf("End"), "Backspace"],
            [END + 1, "Delete"],
            [END + 2, "Backspace"],
        ] as const) {
            const table = await Table.with(two);
            table.note.select(at);
            table.note.key(key);
            expect(table.text()).toBe(NOTE);
            table.note.key(key);
            expect(table.text()).toBe(NOTE);
            undo(table.note.editor.view);
            expect(table.text()).toBe(two);
        }
    });

    it("keeps a list above the table from taking it", async () => {
        const text = `- pots\n\n${TABLE}\n\nEnd`;
        const table = await Table.with(text);
        table.note.select(7);
        table.note.key("Backspace");
        table.note.select(7);
        table.note.key("Delete");
        expect(table.cell(2, 1)?.textContent).toBe("South");
    });

    it("stays for one of several cursors, while another is at a table", async () => {
        const text = `${NOTE}\n\n${TABLE}\n\nLast`;
        const table = await Table.with(text);
        table.note.editor.view.dispatch({
            selection: EditorSelection.create([
                // Under one table, and at the end of the other.
                EditorSelection.cursor(text.indexOf("End")),
                EditorSelection.cursor(text.indexOf("\n\nLast")),
            ]),
        });
        table.note.key("Backspace");
        expect(table.text()).toBe(text);
    });

    it("goes with the table when both are chosen", async () => {
        const table = await Table.with();
        table.note.select(FROM, END + 2);
        table.note.key("Delete");
        expect(table.text()).toBe("Beds\n\nEnd");
    });
});

describe("a bar typed with its backslash", () => {
    beforeEach(() => vi.useRealTimers());

    it("does not keep a sync out of the cell, and is not written over it", async () => {
        const table = await Table.with();
        table.click(1, 1);
        table.write("a\\|b");
        await table.sync(table.text().replace("a\\|b", "Pea"));
        expect(table.field!.value).toBe("Pea");
        table.write("Peas");
        expect(table.text()).toBe(NOTE.replace("North", "Peas"));
        undo(table.note.editor.view);
        expect(table.text()).toBe(NOTE.replace("North", "Pea"));
    });
});

describe("a format over all of a note with a table", () => {
    const bold = (text: string) => text.replace("Beds", "**Beds**").replace("End", "**End**");
    const italic = (text: string) => text.replace("Beds", "*Beds*").replace("End", "*End*");
    const cells = (text: string, mark: string) =>
        text.replace(/(Plant|Bed(?= \|)|Bean|North|Leek|South)/g, `${mark}$1${mark}`);

    for (const [kind, wrap, mark] of [
        ["bold", bold, "**"],
        ["italic", italic, "*"],
    ] as const) {
        it(`makes the text around a table with widths ${kind}, and leaves the table`, async () => {
            const table = await Table.with(WIDE);
            const { view } = table.note.editor;
            table.note.select(0, WIDE.length);
            expect(InlineFormat.toggle(view, kind)).toBe(true);
            expect(table.text()).toBe(wrap(WIDE));
            undo(view);
            expect(table.text()).toBe(WIDE);
        });

        it(`makes all of a note without widths ${kind}, the cells too`, async () => {
            const table = await Table.with();
            const { view } = table.note.editor;
            table.note.select(0, NOTE.length);
            expect(InlineFormat.toggle(view, kind)).toBe(true);
            expect(table.text()).toBe(cells(wrap(NOTE), mark));
            undo(view);
            expect(table.text()).toBe(NOTE);
        });
    }

    it("takes bold away again with a second press, with and without widths", async () => {
        for (const text of [NOTE, WIDE]) {
            const table = await Table.with(text);
            const { view } = table.note.editor;
            table.note.select(0, text.length);
            InlineFormat.toggle(view, "bold");
            const first = table.text();
            expect(InlineFormat.toggle(view, "bold")).toBe(true);
            expect(table.text()).toBe(text);
            undo(view);
            expect(table.text()).toBe(first);
            undo(view);
            expect(table.text()).toBe(text);
        }
    });

    it("works from the line of widths to the end", async () => {
        const table = await Table.with(WIDE);
        table.note.select(WIDE.indexOf(WIDTHS), WIDE.length);
        InlineFormat.toggle(table.note.editor.view, "bold");
        expect(table.text()).toBe(WIDE.replace("End", "**End**"));
    });
});
