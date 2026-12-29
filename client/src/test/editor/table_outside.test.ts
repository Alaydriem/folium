import { describe, expect, it, vi } from "vitest";
import type { MenuEntry, MenuItem } from "../../js/app/overlay/Menu";
import { Menu } from "../../js/app/overlay/Menu";
import type { Overlays } from "../../js/app/overlay/Overlays";
import { GardenNotes } from "./garden_notes";
import { Table } from "./table_page";

const CLOSED = "This table changed on another device, so the cell closed.";

const BEDS = "| Plant | Bed |\n| --- | --- |\n| Bean | North |\n| Leek | South |";
const SEEDS = "| Seed | Jar |\n| --- | --- |\n| Kale | Red |\n| Dill | Blue |";

const note = (...tables: string[]) => `Garden\n\n${tables.join("\n\nThen\n\n")}\n\nEnd`;

async function open(
    text: string,
    table: number,
    row: number,
    column: number,
    failed = vi.fn(),
): Promise<Table> {
    const page = await Table.with(text, { failed });
    const block = page.dom.querySelectorAll(".cm-table-block")[table];
    page.press(block.querySelector(`[data-row="${row}"][data-column="${column}"]`)!);
    return page;
}

// Which table, row and column the field is in.
function place(page: Table): [number, number, number] | null {
    const at = page.at();
    if (!at) return null;
    const blocks = [...page.dom.querySelectorAll(".cm-table-block")];
    return [blocks.indexOf(page.field!.closest(".cm-table-block")!), ...at];
}

describe("a sync that takes the open cell away", () => {
    it("does not give the head of a deleted table to the next one", async () => {
        const failed = vi.fn();
        const page = await open(note(BEDS, SEEDS), 0, 0, 0, failed);
        const field = page.field!;
        const after = note(SEEDS);
        await page.sync(after);
        expect(page.field).toBeNull();
        field.value = "Plants";
        field.dispatchEvent(new Event("input"));
        expect(page.text()).toBe(after);
        expect(failed).not.toHaveBeenCalled();
    });

    it("does not give a row of a deleted table to one with the same head", async () => {
        const first = "| Plant | Bed |\n| --- | --- |\n| Bean |  |";
        const page = await open(note(first, BEDS), 0, 1, 0);
        await page.sync(note(BEDS));
        expect(page.field).toBeNull();
        expect(page.text()).toBe(note(BEDS));
    });

    it("says so when typed text went with it", async () => {
        const failed = vi.fn();
        const page = await open(note(BEDS, SEEDS), 0, 1, 1, failed);
        page.write("West wall");
        await page.sync(note(SEEDS));
        expect(page.field).toBeNull();
        expect(failed).toHaveBeenCalledExactlyOnceWith(CLOSED);
    });

    it("says nothing when the typed text is still in the note", async () => {
        const failed = vi.fn();
        const page = await open(note(BEDS), 0, 1, 1, failed);
        page.write("West");
        await page.sync(note(BEDS, BEDS).replaceAll("North", "West"));
        expect(page.field).toBeNull();
        expect(failed).not.toHaveBeenCalled();
    });

    it("leaves the note without the keyboard", async () => {
        const page = await open(note(BEDS, SEEDS), 0, 1, 1);
        const focus = vi.spyOn(page.note.editor.view, "focus");
        await page.sync(note(SEEDS));
        expect(focus).not.toHaveBeenCalled();
    });
});

describe("a sync that moves the open cell", () => {
    it("follows a column that changed its place", async () => {
        const page = await open(note(BEDS), 0, 1, 0);
        const swapped = note("| Bed | Plant |\n| --- | --- |\n| North | Bean |\n| South | Leek |");
        await page.sync(swapped);
        expect(place(page)).toEqual([0, 1, 1]);
        page.write("Beanstalk");
        expect(page.text()).toBe(swapped.replace("Bean", "Beanstalk"));
    });

    it("follows a column that got another name", async () => {
        const page = await open(note(BEDS), 0, 1, 1);
        await page.sync(note(BEDS.replace("Bed", "Place")));
        expect(place(page)).toEqual([0, 1, 1]);
    });

    it("closes when two columns got other names and changed places", async () => {
        const page = await open(note(BEDS), 0, 1, 0);
        await page.sync(note("| A | B |\n| --- | --- |\n| North | Bean |\n| South | Leek |"));
        expect(page.field).toBeNull();
    });

    it("closes when one column went and another came at its place", async () => {
        const page = await open(note(BEDS), 0, 1, 1);
        await page.sync(note("| Plant | Sun |\n| --- | --- |\n| Bean | full |\n| Leek | half |"));
        expect(page.field).toBeNull();
    });

    it("closes when one of two equal tables goes", async () => {
        const page = await open(note(BEDS, BEDS), 1, 1, 1);
        await page.sync(note(BEDS));
        expect(page.field).toBeNull();
    });

    it("stays in its table when another one goes", async () => {
        const page = await open(note(BEDS, SEEDS), 1, 2, 1);
        await page.sync(note(SEEDS));
        expect(place(page)).toEqual([0, 2, 1]);
    });

    it("follows rows that move", async () => {
        const page = await open(note(BEDS), 0, 1, 1);
        await page.sync(
            note(
                BEDS.replace(
                    "| Bean | North |\n| Leek | South |",
                    "| Leek | South |\n| Bean | North |",
                ),
            ),
        );
        expect(place(page)).toEqual([0, 2, 1]);
    });

    it("keeps its row among equal ones, and closes when one of them goes", async () => {
        const twice = BEDS.replace("| Leek | South |", "| Bean | North |");
        const page = await open(note(twice), 0, 2, 1);
        await page.sync(note(`${twice}\n| Sage | East |`));
        expect(place(page)).toEqual([0, 2, 1]);
        await page.sync(note(BEDS.replace("Leek | South", "Sage | East")));
        expect(page.field).toBeNull();
    });

    it("closes when the text of the cell went to another row", async () => {
        const page = await open(note(BEDS), 0, 1, 1);
        await page.sync(note(BEDS.replace("| Bean | North |", "| Bean | Far |\n| Sage | North |")));
        expect(page.field).toBeNull();
    });

    it("follows a row by its name when its other cells changed", async () => {
        const page = await open(note(BEDS), 0, 1, 1);
        await page.sync(note(BEDS.replace("| Bean | North |", "| Sage | East |\n| Bean | Far |")));
        expect(place(page)).toEqual([0, 2, 1]);
    });

    it("closes when only a shared value is left of its row", async () => {
        const before = BEDS.replace("South", "North");
        const page = await open(note(before), 0, 1, 0);
        await page.sync(note("| Plant | Bed |\n| --- | --- |\n| Leeks | North |"));
        expect(page.field).toBeNull();
    });

    it("finds its cell after one change that covers two tables", async () => {
        const page = await open(note(BEDS, SEEDS), 1, 2, 1);
        const after = note(BEDS.replace("North", "West"), SEEDS.replace("Red", "Green"));
        await page.sync(after);
        expect(place(page)).toEqual([1, 2, 1]);
        page.write("Blue lid");
        expect(page.text()).toBe(after.replace("Blue", "Blue lid"));
    });

    it("does not act from an open menu on another table", async () => {
        let entries: MenuEntry[] = [];
        const overlays = {
            contextMenu: {
                open: (_event: Event, _title: string, made: MenuEntry[]) => {
                    entries = made;
                    return 1;
                },
            },
        } as unknown as Overlays;
        const page = await Table.with(note(BEDS, SEEDS), { overlays });
        page.click(1, 1);
        page.dom.querySelector<HTMLButtonElement>('button[aria-label="Column menu"]')!.click();
        await page.sync(note(SEEDS));
        const item = entries
            .filter(Menu.isItem)
            .find((entry: MenuItem) => entry.label === "Delete column")!;
        item.pick!(item);
        expect(page.text()).toBe(note(SEEDS));
    });
});

describe("a sync that changes the open cell", () => {
    it("gives the field the new text and keeps the caret", async () => {
        const page = await open(note(BEDS), 0, 1, 1);
        page.write("North wall");
        page.field!.setSelectionRange(10, 10);
        await page.sync(note(BEDS.replace("North", "Far North wall")));
        expect(page.field!.value).toBe("Far North wall");
        expect(page.field!.selectionStart).toBe(14);
        page.write(`${page.field!.value}s`);
        expect(page.text()).toBe(note(BEDS.replace("North", "Far North walls")));
    });

    it("keeps a space typed at the end when another cell changed", async () => {
        const page = await open(note(BEDS), 0, 1, 1);
        page.write("North ");
        await page.sync(note(BEDS.replace("South", "West")));
        expect(page.field!.value).toBe("North ");
    });

    it("does not write to a field that composes", async () => {
        const page = await open(note(BEDS), 0, 1, 1);
        page.field!.dispatchEvent(new Event("compositionstart"));
        page.write("Northe");
        await page.sync(note(BEDS.replace("North", "Far")));
        expect(page.field!.value).toBe("Northe");
        expect(place(page)).toEqual([0, 1, 1]);
    });
});

describe("a sync of the cell while a word composes", () => {
    const done = "done on the other phone";
    const synced = BEDS.replace("North", done);

    async function composing(): Promise<Table> {
        const page = await open(note(BEDS), 0, 1, 1);
        page.field!.dispatchEvent(new Event("compositionstart"));
        page.write("soon");
        return page;
    }

    const end = (page: Table) => page.field!.dispatchEvent(new Event("compositionend"));

    it("gives the field the new text when the word ends", async () => {
        const page = await composing();
        await page.sync(note(synced));
        expect(page.field!.value).toBe("soon");
        // Some keyboards send the composed word once more as it ends.
        page.write("soon");
        end(page);
        expect(page.field!.value).toBe(done);
        await page.sync(note(synced.replace("South", "West")));
        page.write(`${page.field!.value}.`);
        expect(page.text()).toBe(note(synced.replace("South", "West").replace(done, `${done}.`)));
    });

    it("does the same when the table was replaced", async () => {
        const page = await composing();
        const other = `${synced}\n| Sage | East |`;
        await page.sync(note(SEEDS, other));
        end(page);
        expect(page.field!.value).toBe(done);
        await page.sync(note(SEEDS.replace("Red", "Green"), other));
        page.write(`${page.field!.value}.`);
        expect(page.text()).toBe(
            note(SEEDS.replace("Red", "Green"), other.replace(done, `${done}.`)),
        );
    });

    it("keeps the text of a person who types on", async () => {
        const page = await composing();
        await page.sync(note(synced));
        page.write("sooner");
        end(page);
        expect(page.field!.value).toBe("sooner");
        expect(page.text()).toBe(note(BEDS.replace("North", "sooner")));
    });
});

describe("a typed letter after random outside changes", () => {
    it("changes the same cell or nothing", async () => {
        const page = await Table.with("x");
        const { view } = page.note.editor;
        let stayed = 0;
        // Two more seeds make a note where a new table looks much like the one that went.
        const seeds = [...Array.from({ length: 150 }, (_, at) => at + 1), 217, 397];
        for (const seed of seeds) {
            const notes = new GardenNotes(seed);
            const cell = notes.choose();
            const before = notes.text();
            view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: before } });
            const block = page.dom.querySelectorAll(".cm-table-block")[cell.table];
            page.press(
                block.querySelector(`[data-row="${cell.row}"][data-column="${cell.column}"]`)!,
            );
            const field = page.field!;
            notes.change();
            const after = notes.text();
            await page.sync(after);
            field.value = `${field.value}z`;
            field.dispatchEvent(new Event("input"));
            if (page.field) stayed += 1;
            const allowed = [after, notes.typed("z")];
            expect(allowed, `seed ${seed}\n${before}\n---\n${after}`).toContain(page.text());
            page.field?.dispatchEvent(
                new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
            );
        }
        // Closing every time would pass the check above and be of no use.
        expect(stayed).toBeGreaterThan(75);
    });
});
