import { undo } from "@codemirror/commands";
import { describe, expect, it, vi } from "vitest";
import { Menu, type MenuEntry, type MenuItem } from "../../js/app/overlay/Menu";
import type { Overlays } from "../../js/app/overlay/Overlays";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";
import { NOTE, Table, TABLE } from "./table_page";

class Handles {
    entries: MenuEntry[] = [];

    private constructor(public table: Table) {}

    static async with(text = NOTE): Promise<Handles> {
        const handles = new Handles(null as never);
        const overlays = {
            contextMenu: {
                open: (_event: Event, _title: string, entries: MenuEntry[]) => {
                    handles.entries = entries;
                    return 1;
                },
            },
        } as unknown as Overlays;
        handles.table = await Table.with(text, { overlays });
        return handles;
    }

    button(name: string): HTMLButtonElement {
        return this.table.dom.querySelector(`button[aria-label="${name}"]`)!;
    }

    press(name: string): void {
        this.button(name).click();
    }

    labels(): string[] {
        return this.entries.filter(Menu.isItem).map((entry) => entry.label);
    }

    item(label: string): MenuItem {
        return this.entries.filter(Menu.isItem).find((entry) => entry.label === label)!;
    }

    pick(label: string): void {
        const item = this.item(label);
        item.pick!(item);
    }

    hover(row: number, column: number): void {
        this.table
            .cell(row, column)
            .dispatchEvent(
                new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }),
            );
    }

    undo(): void {
        undo(this.table.note.editor.view);
    }
}

const NAMES = ["Column menu", "Row menu", "Add a column", "Add a row"];

describe("the handles of a table", () => {
    it("show for the open cell and for the cell under the pointer only", async () => {
        const handles = await Handles.with();
        const shown = () => NAMES.filter((name) => !handles.button(name).hidden);
        expect(shown()).toEqual([]);
        handles.table.click(1, 0);
        expect(shown()).toEqual(NAMES);
        handles.table.key("Escape");
        expect(shown()).toEqual([]);
        handles.hover(2, 1);
        expect(shown()).toEqual(NAMES);
    });

    it("are not there in a read-only note", async () => {
        const api = new FakeApi();
        const open = api.openDocument.bind(api);
        api.openDocument = async (repoId, path) => ({
            ...(await open(repoId, path)),
            read_only: "NotText" as never,
        });
        document.body.replaceChildren();
        const note = await OpenNote.with(NOTE, {}, api);
        expect(note.editor.view.contentDOM.querySelector(".cm-table")).not.toBeNull();
        expect(note.editor.view.contentDOM.querySelector("button")).toBeNull();
    });

    it("add a column and a row at the end, and open the new cell", async () => {
        const handles = await Handles.with();
        const { table } = handles;
        table.click(1, 0);
        handles.press("Add a column");
        expect(table.text()).toContain("| Plant | Bed |  |\n| --- | --- | --- |");
        expect(table.at()).toEqual([0, 2]);
        handles.undo();
        expect(table.text()).toBe(NOTE);
        table.click(1, 1);
        handles.press("Add a row");
        expect(table.text()).toBe(NOTE.replace("South |", "South |\n|  |  |"));
        expect(table.at()).toEqual([3, 0]);
    });

    it("take over what is composed before they act", async () => {
        const handles = await Handles.with();
        const { table } = handles;
        table.click(1, 0);
        table.field!.dispatchEvent(new Event("compositionstart"));
        table.field!.value = "Beano";
        handles.press("Add a row");
        expect(table.text()).toBe(
            NOTE.replace("Bean", "Beano").replace("South |", "South |\n|  |  |"),
        );
        expect(table.at()).toEqual([3, 0]);
        expect(table.field!.value).toBe("");
    });
});

describe("the menu of a column", () => {
    it("has its entries, and none to delete the only column", async () => {
        const handles = await Handles.with();
        handles.table.click(1, 0);
        handles.press("Column menu");
        expect(handles.labels()).toEqual([
            "Insert column left",
            "Insert column right",
            "Sort by this column",
            "Edit table as text",
            "Delete column",
        ]);
        expect(handles.item("Delete column").danger).toBe(true);

        const one = await Handles.with("x\n\n| a |\n| - |\n| 1 |");
        one.table.click(1, 0);
        one.press("Column menu");
        expect(one.labels()).not.toContain("Delete column");
    });

    it("inserts a column on either side and opens it in the same row, as one step", async () => {
        const handles = await Handles.with();
        const { table } = handles;
        table.click(2, 1);
        handles.press("Column menu");
        handles.pick("Insert column left");
        expect(table.text()).toContain("| Leek |  | South |");
        expect(table.at()).toEqual([2, 1]);
        expect(table.field!.value).toBe("");
        handles.undo();
        expect(table.text()).toBe(NOTE);
        table.click(1, 1);
        handles.press("Column menu");
        handles.pick("Insert column right");
        expect(table.text()).toContain("| Bean | North |  |");
        expect(table.at()).toEqual([1, 2]);
    });

    it("deletes a column and opens the nearest cell", async () => {
        const handles = await Handles.with();
        const { table } = handles;
        table.click(2, 1);
        handles.press("Column menu");
        handles.pick("Delete column");
        expect(table.text()).toBe("Beds\n\n| Plant |\n| --- |\n| Bean |\n| Leek |\n\nEnd");
        expect(table.at()).toEqual([2, 0]);
        handles.undo();
        expect(table.text()).toBe(NOTE);
    });

    it("sorts A to Z, then Z to A, and the open cell follows its row", async () => {
        const handles = await Handles.with(NOTE.replace("Bean", "Pea"));
        const { table } = handles;
        const before = table.text();
        table.click(1, 0);
        handles.press("Column menu");
        handles.pick("Sort by this column");
        expect(table.text()).toContain("| Leek | South |\n| Pea | North |");
        expect(table.at()).toEqual([2, 0]);
        expect(table.field!.value).toBe("Pea");
        handles.press("Column menu");
        handles.pick("Sort by this column");
        expect(table.text()).toBe(before);
        expect(table.at()).toEqual([1, 0]);
        handles.undo();
        expect(table.text()).toContain("| Leek | South |\n| Pea | North |");
    });

    it("sorts from the arrow in the heading, and opens no cell", async () => {
        const handles = await Handles.with(NOTE.replace("Bean", "Pea"));
        const { table } = handles;
        const before = table.text();
        const arrow = handles.button("Sort by this column");
        const order = (wanted: string) =>
            vi.waitFor(() => expect([arrow.hidden, arrow.dataset.order]).toEqual([false, wanted]));
        expect(arrow.hidden).toBe(true);
        handles.hover(2, 0);
        await order("descending");
        arrow.click();
        expect(table.text()).toContain("| Leek | South |\n| Pea | North |");
        expect(table.at()).toBeNull();
        await order("ascending");
        arrow.click();
        expect(table.text()).toBe(before);
        handles.undo();
        expect(table.text()).toContain("| Leek | South |\n| Pea | North |");
        expect(table.at()).toBeNull();
    });

    it("has no arrow for a table with one row", async () => {
        const handles = await Handles.with("x\n\n| a |\n| - |\n| 1 |");
        const place = vi.spyOn(handles.table.note.editor.view, "requestMeasure");
        handles.hover(1, 0);
        const { read, write } = place.mock.calls[0][0]!;
        write!(read(handles.table.note.editor.view), handles.table.note.editor.view);
        expect(handles.button("Column menu").hidden).toBe(false);
        expect(handles.button("Sort by this column").hidden).toBe(true);
    });

    it("writes nothing when no sort changes the order", async () => {
        const handles = await Handles.with("x\n\n| a |\n| - |\n| 1 |\n| 1 |");
        const { table } = handles;
        table.click(1, 0);
        handles.press("Column menu");
        const dispatch = vi.spyOn(table.note.editor.view, "dispatch");
        handles.pick("Sort by this column");
        expect(dispatch).not.toHaveBeenCalled();
    });

    it("shows the table as text", async () => {
        const handles = await Handles.with();
        handles.table.click(1, 0);
        handles.press("Column menu");
        handles.pick("Edit table as text");
        expect(handles.table.dom.querySelector(".cm-table")).toBeNull();
        expect(handles.table.text()).toBe(NOTE);
    });
});

describe("the menu of a row", () => {
    it("has no entry to delete the head or to insert over it", async () => {
        const handles = await Handles.with();
        handles.table.click(1, 0);
        handles.press("Row menu");
        expect(handles.labels()).toEqual([
            "Insert row above",
            "Insert row below",
            "Edit table as text",
            "Delete row",
        ]);
        expect(handles.item("Delete row").danger).toBe(true);
        handles.table.click(0, 0);
        handles.press("Row menu");
        expect(handles.labels()).toEqual(["Insert row below", "Edit table as text"]);
    });

    it("inserts a row and opens it in the same column", async () => {
        const handles = await Handles.with();
        const { table } = handles;
        table.click(1, 1);
        handles.press("Row menu");
        handles.pick("Insert row above");
        expect(table.text()).toBe(NOTE.replace("| Bean", "|  |  |\n| Bean"));
        expect(table.at()).toEqual([1, 1]);
        handles.press("Row menu");
        handles.pick("Insert row below");
        expect(table.text()).toBe(NOTE.replace("| Bean", "|  |  |\n|  |  |\n| Bean"));
        expect(table.at()).toEqual([2, 1]);
    });

    it("deletes the row of the pointer and opens the nearest cell", async () => {
        const handles = await Handles.with();
        const { table } = handles;
        handles.hover(2, 1);
        handles.press("Row menu");
        handles.pick("Delete row");
        expect(table.text()).toBe(NOTE.replace("\n| Leek | South |", ""));
        expect(table.at()).toEqual([1, 1]);
        handles.undo();
        expect(table.text()).toBe(NOTE);
    });
});

describe("a change from outside while a menu is open", () => {
    const WIDER =
        "| N | Plant | Bed |\n| - | --- | --- |\n| 1 | Kale | East |\n| 2 | Bean | North |\n| 3 | Leek | South |";

    it("does the action on the same column and row", async () => {
        const handles = await Handles.with();
        const { table } = handles;
        table.click(1, 1);
        handles.press("Column menu");
        await table.sync(NOTE.replace(TABLE, WIDER));
        handles.pick("Delete column");
        expect(table.text()).toContain("| 2 | Bean |\n| 3 | Leek |");

        const rows = await Handles.with();
        rows.table.click(2, 0);
        rows.press("Row menu");
        await rows.table.sync(NOTE.replace("| Bean", "| Kale | East |\n| Bean"));
        rows.pick("Delete row");
        expect(rows.table.text()).toBe(
            NOTE.replace("| Bean", "| Kale | East |\n| Bean").replace("\n| Leek | South |", ""),
        );
    });

    it("does nothing when the column or the row is gone", async () => {
        for (const [menu, entry, gone] of [
            ["Column menu", "Insert column left", "x\n\nEnd"],
            ["Row menu", "Delete row", NOTE.replace("\n| Leek | South |", "")],
            ["Column menu", "Delete column", NOTE.replace(TABLE, "| Plant |\n| --- |\n| Bean |")],
        ]) {
            const handles = await Handles.with();
            handles.table.click(2, 1);
            handles.press(menu);
            await handles.table.sync(gone);
            handles.pick(entry);
            expect(handles.table.text()).toBe(gone);
        }
    });
});
