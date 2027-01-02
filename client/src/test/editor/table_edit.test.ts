import { EditorSelection, StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";
import { LinkOpener } from "../../js/app/editor/LinkOpener";
import type { NoteEditorOptions } from "../../js/app/editor/NoteEditorOptions";
import { Menu, type MenuEntry } from "../../js/app/overlay/Menu";
import type { Overlays } from "../../js/app/overlay/Overlays";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";
import { NOTE, Table, TABLE } from "./table_page";

describe("a table in a note", () => {
    it("shows as a table with the cursor in the note, and no field", async () => {
        const table = await Table.with();
        table.note.focus();
        table.note.select(2);
        expect(table.cell(0, 0).textContent).toBe("Plant");
        expect(table.cell(2, 1).textContent).toBe("South");
        expect(table.field).toBeNull();
        expect(table.dom.textContent).not.toContain("|");
    });

    it("opens one cell with its Markdown, and leaving it changes nothing", async () => {
        const text = "| a |\n| - |\n| **x** \\| y |";
        const table = await Table.with(text);
        table.click(1, 0);
        expect(table.dom.querySelectorAll("textarea")).toHaveLength(1);
        expect(table.field!.value).toBe("**x** | y");
        table.key("Escape");
        expect(table.field).toBeNull();
        expect(table.text()).toBe(text);
        await table.note.editor.flush();
        expect(await table.note.onDisk()).toBe(text);
    });

    it("changes only the open cell, and keeps a space typed at the end", async () => {
        const table = await Table.with();
        table.click(1, 1);
        const field = table.field;
        table.write("North ");
        expect(table.text()).toBe(NOTE);
        table.write("North a|b");
        expect(table.text()).toBe(NOTE.replace("North", "North a\\|b"));
        expect(table.field).toBe(field);
        expect(table.field!.value).toBe("North a|b");
        await table.note.editor.flush();
        expect(await table.note.onDisk()).toBe(table.text());
    });

    it("brings the old text back with undo, and again with redo", async () => {
        const table = await Table.with();
        table.click(1, 0);
        table.write("Bea");
        table.write("Pea");
        table.key("z", { ctrlKey: true });
        expect(table.text()).toBe(NOTE);
        expect(table.field!.value).toBe("Bean");
        table.key("y", { ctrlKey: true });
        expect(table.text()).toBe(NOTE.replace("Bean", "Pea"));
        expect(table.field!.value).toBe("Pea");
    });

    it("keeps the other widgets and the field while text changes elsewhere", async () => {
        const table = await Table.with();
        const block = table.dom.querySelector(".cm-table-block");
        const cell = table.cell(1, 0).firstChild;
        table.note.select(0);
        table.note.type("My ");
        expect(table.dom.querySelector(".cm-table-block")).toBe(block);
        expect(table.cell(1, 0).firstChild).toBe(cell);
    });
});

describe("keys in a cell", () => {
    it("go to the next and the last cell with Tab", async () => {
        const table = await Table.with();
        table.click(0, 1);
        table.key("Tab");
        expect(table.at()).toEqual([1, 0]);
        expect(table.field!.value).toBe("Bean");
        table.key("Tab", { shiftKey: true });
        expect(table.at()).toEqual([0, 1]);
        expect(table.text()).toBe(NOTE);
    });

    it("add a row with Tab in the last cell", async () => {
        const table = await Table.with();
        table.click(2, 1);
        table.key("Tab");
        expect(table.text()).toBe(NOTE.replace("South |", "South |\n|  |  |"));
        expect(table.at()).toEqual([3, 0]);
        table.write("Kale");
        expect(table.text()).toBe(NOTE.replace("South |", "South |\n| Kale |  |"));
    });

    it("go down and up with Enter, and leave the table from the last row", async () => {
        const table = await Table.with();
        table.click(0, 1);
        table.key("Enter");
        expect(table.at()).toEqual([1, 1]);
        table.key("Enter", { shiftKey: true });
        expect(table.at()).toEqual([0, 1]);
        table.click(2, 0);
        table.key("Enter");
        expect(table.field).toBeNull();
        expect(table.head()).toBe(NOTE.indexOf("South |") + "South |".length + 1);
        expect(table.text()).toBe(NOTE);
    });

    it("go over the edge of the field to the next cell, and out at the edge of the table", async () => {
        const table = await Table.with();
        table.click(1, 0);
        table.field!.setSelectionRange(4, 4);
        table.key("ArrowRight");
        expect(table.at()).toEqual([1, 1]);
        expect(table.field!.selectionStart).toBe(0);
        table.key("ArrowLeft");
        expect(table.at()).toEqual([1, 0]);
        table.key("ArrowDown");
        expect(table.at()).toEqual([2, 0]);
        table.key("ArrowUp");
        table.key("ArrowUp");
        expect(table.at()).toEqual([0, 0]);
        table.key("ArrowUp");
        expect(table.field).toBeNull();
        expect(table.head()).toBe(NOTE.indexOf("| Plant") - 1);
        table.click(2, 1);
        table.field!.setSelectionRange(5, 5);
        table.key("ArrowRight");
        expect(table.field).toBeNull();
        expect(table.text()).toBe(NOTE);
    });

    it("put what is typed after the table below it, and not in a new row", async () => {
        const table = await Table.with(`${TABLE}`);
        table.click(1, 0);
        table.key("Escape");
        table.note.type("Then");
        expect(table.text()).toBe(`${TABLE}\n\nThen`);
        expect(table.cell(2, 0).textContent).toBe("Leek");

        const gap = await Table.with(NOTE);
        gap.click(1, 0);
        gap.key("Escape");
        gap.note.type("T");
        gap.note.type("o");
        expect(gap.text()).toBe(`Beds\n\n${TABLE}\n\nTo\nEnd`);
        expect(gap.dom.querySelector(".cm-table")).not.toBeNull();
    });

    it("format the chosen words, and take the format away again", async () => {
        const table = await Table.with();
        table.click(1, 1);
        for (const [key, shiftKey, mark] of [
            ["b", false, "**"],
            ["i", false, "*"],
            ["e", false, "`"],
            ["X", true, "~~"],
        ] as const) {
            table.field!.setSelectionRange(0, 5);
            table.key(key, { ctrlKey: true, shiftKey });
            expect(table.text()).toBe(NOTE.replace("North", `${mark}North${mark}`));
            const { selectionStart, selectionEnd, value } = table.field!;
            expect(value.slice(selectionStart, selectionEnd)).toBe("North");
            table.key(key, { ctrlKey: true, shiftKey });
            expect(table.text()).toBe(NOTE);
        }
    });

    it("open the search of the note with Mod-f", async () => {
        const table = await Table.with();
        table.click(1, 0);
        table.key("f", { ctrlKey: true });
        expect(table.note.editor.view.dom.querySelector(".cm-search")).not.toBeNull();
    });

    it("do not write to the field while it composes", async () => {
        const table = await Table.with();
        table.click(1, 1);
        const field = table.field!;
        field.dispatchEvent(new Event("compositionstart"));
        table.write("Northe ");
        expect(table.text()).toBe(NOTE.replace("North", "Northe"));
        table.key("Enter", { isComposing: true });
        expect(table.at()).toEqual([1, 1]);
        // The same cell changes on another device while the word is composed.
        await table.sync(table.text().replace("Northe", "Far"));
        expect(table.at()).toEqual([1, 1]);
        expect(field.value).toBe("Northe ");
        field.dispatchEvent(new Event("compositionend"));
        expect(field.value).toBe("Far");
    });
});

describe("paste in a cell", () => {
    it("makes line breaks one space", async () => {
        const table = await Table.with();
        table.click(1, 1);
        table.field!.setSelectionRange(0, 5);
        table.paste({ text: "east\r\nwall\n\nbed" });
        expect(table.text()).toBe(NOTE.replace("North", "east wall bed"));
    });

    it("refuses files and says so", async () => {
        const failed = vi.fn();
        const table = await Table.with(NOTE, { failed });
        table.click(1, 1);
        table.paste({ files: [new File(["x"], "leaf.png", { type: "image/png" })] });
        expect(table.text()).toBe(NOTE);
        expect(failed).toHaveBeenCalledOnce();
    });
});

describe("a change from outside while a cell is open", () => {
    it("moves the open cell with its row, and keeps the typed text", async () => {
        const table = await Table.with();
        table.click(2, 1);
        table.write("West");
        const field = table.field;
        const typed = NOTE.replace("South", "West");
        await table.sync(typed.replace("| Bean", "| Kale | East |\n| Bean"));
        expect(table.at()).toEqual([3, 1]);
        expect(table.field).toBe(field);
        table.write("West end");
        expect(table.text()).toBe(
            NOTE.replace("South", "West end").replace("| Bean", "| Kale | East |\n| Bean"),
        );
    });

    it("moves with a new column, and takes a change of the same cell", async () => {
        const table = await Table.with();
        table.click(1, 1);
        table.write("West");
        await table.sync(
            "Beds\n\n| N | Plant | Bed |\n| - | --- | --- |\n| 1 | Bean | Far |\n| 2 | Leek | South |\n\nEnd",
        );
        expect(table.at()).toEqual([1, 2]);
        expect(table.field!.value).toBe("Far");
        table.write("Fary");
        expect(table.text()).toContain("| 1 | Bean | Fary |");
    });

    it("closes with no write when the row, the column or the table is gone", async () => {
        for (const gone of [
            NOTE.replace("| Bean | North |\n", ""),
            NOTE.replace("| Plant | Bed |", "| Plant |")
                .replace("| --- | --- |", "| --- |")
                .replace("| Bean | North |", "| Bean |")
                .replace("| Leek | South |", "| Leek |"),
            "Beds\n\nEnd",
        ]) {
            const table = await Table.with();
            table.click(1, 1);
            await table.sync(gone);
            expect(table.field).toBeNull();
            expect(table.text()).toBe(gone);
            await table.note.editor.flush();
            expect(await table.note.onDisk()).toBe(gone);
        }
    });
});

describe("a table and the text around it", () => {
    it("opens its first or last row with the arrows", async () => {
        const text = `Beds\n${TABLE}\n\nEnd`;
        const table = await Table.with(text);
        table.note.focus();
        table.note.select(1);
        table.note.key("ArrowDown");
        expect(table.at()).toEqual([0, 0]);
        table.key("Escape");
        table.note.select(text.indexOf("\n\nEnd") + 1);
        table.note.key("ArrowUp");
        expect(table.at()).toEqual([2, 0]);
        expect(table.text()).toBe(text);
    });

    it("opens a cell, and deletes nothing, with Backspace after it and Delete before it", async () => {
        const table = await Table.with();
        const from = NOTE.indexOf("| Plant");
        const to = from + TABLE.length;
        table.note.select(to);
        table.note.key("Backspace");
        expect(table.text()).toBe(NOTE);
        expect(table.at()).toEqual([2, 1]);
        table.key("Escape");
        table.note.select(from);
        table.note.key("Delete");
        expect(table.text()).toBe(NOTE);
        expect(table.at()).toEqual([0, 0]);

        const joined = await Table.with(`Beds\n${TABLE}`);
        joined.note.select(4);
        joined.note.key("Delete");
        expect(joined.text()).toBe(`Beds\n${TABLE}`);
        expect(joined.at()).toEqual([0, 0]);
    });

    it("goes as Markdown with a selection over it", async () => {
        const table = await Table.with();
        table.note.select(0, NOTE.length);
        expect(table.field).toBeNull();
        table.note.key("Backspace");
        expect(table.text()).toBe("");
    });

    it("marks the cell that a search chose, and opens it when the note gets the focus", async () => {
        const table = await Table.with();
        const at = NOTE.indexOf("South");
        table.note.editor.view.dispatch({ selection: EditorSelection.range(at, at + 3) });
        expect(table.cell(2, 1).classList.contains("cm-cell-found")).toBe(true);
        expect(table.field).toBeNull();
        table.note.focus();
        table.note.editor.view.dispatch({ selection: EditorSelection.range(at, at + 3) });
        expect(table.at()).toEqual([2, 1]);
        expect([table.field!.selectionStart, table.field!.selectionEnd]).toEqual([0, 3]);
        expect(table.text()).toBe(NOTE);
    });

    it("shows as text what is typed into a hidden place", async () => {
        const table = await Table.with();
        const at = NOTE.indexOf("South");
        table.note.select(at);
        table.note.type("x");
        expect(table.text()).toBe(NOTE.replace("South", "xSouth"));
        expect(table.dom.querySelector(".cm-table")).toBeNull();
        expect(table.dom.textContent).toContain("xSouth");
    });

    it("stays text while a person types it by hand, until the caret leaves it", async () => {
        const table = await Table.with("\n");
        table.note.select(1);
        for (const part of ["| a | b |", "\n", "|---|---|", "\n", "| 1", " | 2 |"]) {
            table.note.type(part);
            expect(table.dom.querySelector(".cm-table")).toBeNull();
        }
        expect(table.text()).toBe("\n| a | b |\n|---|---|\n| 1 | 2 |");
        table.note.select(0);
        expect(table.cell(1, 1).textContent).toBe("2");
    });

    it("shows as text on request, until the caret leaves it", async () => {
        const table = await Table.with();
        const from = NOTE.indexOf("| Plant");
        table.note.editor.tables!.asText(from);
        expect(table.dom.querySelector(".cm-table")).toBeNull();
        expect(table.dom.textContent).toContain("| Bean | North |");
        table.note.select(from + 3);
        expect(table.dom.querySelector(".cm-table")).toBeNull();
        table.note.select(0);
        expect(table.dom.querySelector(".cm-table")).not.toBeNull();
        expect(table.text()).toBe(NOTE);
    });

    it("keeps its plain look in a quote and in a list", async () => {
        const text = "x\n\n> | a |\n> | - |\n\n- y\n\n  | b |\n  | - |";
        const table = await Table.with(text);
        expect(table.dom.querySelector(".cm-table")).toBeNull();
        expect(table.dom.querySelectorAll(".cm-table-row")).toHaveLength(2);
    });

    it("opens no field in a read-only note", async () => {
        const api = new FakeApi();
        const open = api.openDocument.bind(api);
        api.openDocument = async (repoId, path) => ({
            ...(await open(repoId, path)),
            read_only: "NotText" as never,
        });
        document.body.replaceChildren();
        const note = await OpenNote.with(NOTE, {}, api);
        const cell = note.editor.view.contentDOM.querySelector('[data-row="1"]')!;
        cell.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
        note.focus();
        note.select(NOTE.indexOf("South"));
        expect(note.editor.view.contentDOM.querySelector("textarea")).toBeNull();
        expect(note.editor.view.contentDOM.querySelector(".cm-table")).not.toBeNull();
        expect(note.text()).toBe(NOTE);
    });

    it("hides the line with the column widths of Octarine, and keeps it", async () => {
        const text = `x\n<!--octarine-table-cols:120,80-->\n${TABLE}`;
        const table = await Table.with(text);
        expect(table.dom.textContent).not.toContain("octarine");
        table.note.select(text.length);
        table.note.key("Backspace");
        expect(table.text()).toBe(text);
        table.key("Escape");
        table.click(1, 0);
        table.write("Pea");
        expect(table.text()).toBe(text.replace("Bean", "Pea"));
    });

    it("follows a link in a closed cell with a click", async () => {
        const openWeb = vi.fn();
        const table = await Table.with("| a |\n| - |\n| [seeds](https://example.org/s) |", {
            host: { openNote: () => {}, openFile: () => {}, openWeb },
        });
        table.press(table.cell(1, 0).querySelector(".cm-link")!);
        expect(openWeb).toHaveBeenCalledWith("https://example.org/s");
        expect(table.field).toBeNull();
    });
});

describe("a link in a closed cell", () => {
    const menuOn = async (text: string) => {
        let entries: MenuEntry[] = [];
        const followRaw = vi.spyOn(LinkOpener.prototype, "follow").mockResolvedValue(undefined);
        const overlays = {
            contextMenu: {
                open: (_event: Event, _title: string, made: MenuEntry[]) => {
                    entries = made;
                    return 1;
                },
            },
        } as unknown as Overlays;
        const table = await Table.with(`x\n\n| a |\n| - |\n| ${text} |`, { overlays });
        table
            .cell(1, 0)
            .querySelector(".cm-link")!
            .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        const items = () => entries.filter(Menu.isItem);
        const pick = (label: string) => {
            const item = items().find((entry) => entry.label === label)!;
            item.pick!(item);
        };
        return { table, followRaw, pick, labels: () => items().map((entry) => entry.label) };
    };

    it("opens from the menu without the backslash of its bar", async () => {
        const { followRaw, pick, labels } = await menuOn("[[Seeds\\|my seeds]]");
        expect(labels()).not.toContain("Change where it goes");
        pick("Open");
        expect(followRaw.mock.calls[0][0].raw).toBe("[[Seeds|my seeds]]");
        followRaw.mockRestore();
    });

    it("keeps its bar escaped when the link is removed", async () => {
        for (const link of ["[[Seeds\\|red \\| blue]]", "[red \\| blue](https://example.org/s)"]) {
            const { table, pick, followRaw } = await menuOn(link);
            pick("Remove link, keep text");
            expect(table.text()).toBe("x\n\n| a |\n| - |\n| red \\| blue |");
            followRaw.mockRestore();
        }
    });
});

describe("an edit beside a table", () => {
    it("keeps the other cursors with Backspace at a table", async () => {
        const table = await Table.with();
        const to = NOTE.indexOf("| Plant") + TABLE.length;
        table.note.editor.view.dispatch({
            selection: EditorSelection.create([
                EditorSelection.cursor(4),
                EditorSelection.cursor(to),
            ]),
        });
        table.note.key("Backspace");
        expect(table.text()).toBe(NOTE.replace("Beds", "Bed"));
        expect(table.at()).toEqual([2, 1]);
    });

    it("does not move a line into a table", async () => {
        const text = `Beds\n${TABLE}\n\nEnd`;
        const table = await Table.with(text);
        table.note.select(0);
        table.note.key("ArrowDown", { altKey: true });
        expect(table.text()).toBe(text);
        table.note.select(text.length);
        table.note.key("ArrowUp", { altKey: true });
        expect(table.text()).toBe(text);
        table.note.select(text.length - 4);
        table.note.key("ArrowUp", { altKey: true });
        expect(table.text()).toBe(text);
    });

    it("does not move a line against a table from the empty line beside it", async () => {
        for (const [text, at, key] of [
            [`${TABLE}\n\nEnd`, TABLE.length + 1, "ArrowDown"],
            [`Beds\n\n${TABLE}`, 5, "ArrowUp"],
        ] as const) {
            const table = await Table.with(text);
            table.note.select(at);
            table.note.key(key, { altKey: true });
            expect(table.text()).toBe(text);
        }
    });

    it("keeps the caret and the marks of an edit that gets a line of its own", async () => {
        const table = await Table.with();
        const { view } = table.note.editor;
        const marked = StateEffect.define<null>();
        const seen: boolean[] = [];
        view.dispatch({
            effects: StateEffect.appendConfig.of(
                EditorView.updateListener.of((update) => {
                    for (const made of update.transactions) {
                        if (made.docChanged) seen.push(made.effects.some((e) => e.is(marked)));
                    }
                }),
            ),
        });
        table.note.select(0);
        const from = NOTE.indexOf("| Plant");
        view.dispatch({
            changes: { from, insert: "![[leaf.png]]" },
            effects: marked.of(null),
            userEvent: "input.paste",
        });
        expect(table.text()).toBe(NOTE.replace("| Plant", "![[leaf.png]]\n\n| Plant"));
        expect(table.head()).toBe(0);
        expect(seen).toEqual([true]);
    });
});

describe("the hidden copy that keeps a column wide", () => {
    const cellOf = (table: Table) => table.cell(1, 0);

    it("holds the words of the cell for the style, and no text that can be read or copied", async () => {
        const table = await Table.with(NOTE.replace("Bean", "Bean **pod** [[Sow]]"));
        const floor = cellOf(table).querySelector<HTMLElement>(".cm-cell-floor")!;
        const words = [...floor.querySelectorAll<HTMLElement>("[data-words]")];

        expect(words.map((part) => part.dataset.words).join("")).toBe("Bean pod**** Sow");
        expect(floor.textContent).toBe("");
        expect(floor.getAttribute("aria-hidden")).toBe("true");
        expect(floor.querySelector(".cm-link")).toBeNull();
    });

    it("has room for the width that a picture is given, and not for its words", async () => {
        const table = await Table.with(
            NOTE.replace("Bean", '<img src="a.png" alt="x" width="48">'),
        );
        const floor = cellOf(table).querySelector<HTMLElement>(".cm-cell-floor")!;

        expect(floor.querySelector("img")).toBeNull();
        expect(floor.querySelector<HTMLElement>(".cm-cell-room")!.style.width).toBe("48px");
    });

    it("closes the open cell with a press beside the table", async () => {
        const table = await Table.with();
        table.click(1, 0);
        expect(table.field).not.toBeNull();
        table.press(table.dom.querySelector(".cm-table-block")!);

        expect(table.field).toBeNull();
        expect(table.text()).toBe(NOTE);
    });

    it("follows what is typed while the cell is open, and stays when it closes", async () => {
        const table = await Table.with();
        const words = () =>
            cellOf(table).querySelector<HTMLElement>(".cm-cell-floor [data-words]")!.dataset.words;
        table.click(1, 0);
        expect(words()).toBe("Bean");
        table.write("Broad bean");
        expect(words()).toBe("Broad bean");
        table.key("Escape");
        expect(table.field).toBeNull();
        expect(words()).toBe("Broad bean");
        expect(cellOf(table).textContent).toBe("Broad bean");
    });
});
