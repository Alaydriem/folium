import { afterEach, describe, expect, it, vi } from "vitest";
import { NOTE, Table } from "./table_page";

// The parser of the note stops after a slice of time and goes on later. A clock that jumps at each
// look makes it stop after its first block, as a slow phone or a busy computer does.
function slowClock(): void {
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => (now += 30));
}

const changed = (text: string) => text.replace("Beds", "Our beds").replace("End", "The end");

describe("an open cell while the parser is behind", () => {
    afterEach(() => void vi.restoreAllMocks());

    it("stays with its caret when a letter is typed", async () => {
        const table = await Table.with();
        table.click(1, 0);
        slowClock();
        table.write("Beans");
        expect(table.at()).toEqual([1, 0]);
        expect(table.field!.value).toBe("Beans");
        expect(table.field!.selectionStart).toBe(5);
        expect(document.activeElement).toBe(table.field);
        table.write("Beanstalk");
        expect(table.text()).toBe(NOTE.replace("Bean", "Beanstalk"));
    });

    it("stays when the disk changes the lines above and below", async () => {
        const table = await Table.with();
        table.click(1, 0);
        table.write("Beans");
        await table.note.editor.flush();
        slowClock();
        await table.sync(changed(table.text()));
        expect(table.text()).toBe(changed(NOTE.replace("Bean", "Beans")));
        expect(table.at()).toEqual([1, 0]);
        expect(table.field!.value).toBe("Beans");
    });
});
