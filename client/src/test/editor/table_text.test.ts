import { markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { TableCells } from "../../js/app/editor/TableCells";
import { TableText, type TableChange } from "../../js/app/editor/TableText";

const BEFORE = "Beds\n\n";
const AFTER = "\n\nWater on Monday.\n";

const PIPED = [
    "| Bed   | Plant | Count |",
    "| :---- | :---: | ----: |",
    "| north | leek  |     9 |",
    "| south | bean  |    10 |",
].join("\n");

const BARE = ["Bed | Plant", ":-- | --:", "north | leek", "south | bean"].join("\n");

class Note {
    readonly table: TableText;

    constructor(private readonly text: string) {
        this.table = TableText.read(text, BEFORE.length);
    }

    // The table after the changes, taken out of a note that must be the same around it.
    after(changes: TableChange[]): string {
        const doc = BEFORE + this.text + AFTER;
        const result = EditorState.create({ doc }).update({ changes }).state.doc.toString();
        expect(result.startsWith(BEFORE)).toBe(true);
        expect(result.endsWith(AFTER)).toBe(true);
        return result.slice(BEFORE.length, -AFTER.length);
    }
}

// The cells of each row, as the parser of the editor reads them.
class Parsed {
    static rows(table: string): string[][] {
        const rows: string[][] = [];
        let tables = 0;
        markdownLanguage.parser.parse(table).iterate({
            enter: (node) => {
                if (node.name === "Table") {
                    tables += 1;
                    expect([node.from, node.to]).toEqual([
                        table.length - table.trimStart().length,
                        table.length,
                    ]);
                }
                if (node.name === "TableHeader" || node.name === "TableRow") {
                    rows.push(TableCells.split(table.slice(node.from, node.to)));
                }
            },
        });
        expect(tables).toBe(1);
        return rows;
    }
}

describe("reading a table", () => {
    it("gives the head as row 0 and leaves the divider out", () => {
        const { table } = new Note(PIPED);
        expect(table.rowCount).toBe(3);
        expect(table.columnCount).toBe(3);
        expect(table.cell(0, 1)).toBe("Plant");
        expect(table.cell(2, 2)).toBe("10");
    });

    it("gives the range of a cell in the note", () => {
        const { table } = new Note(PIPED);
        const range = table.range(1, 1)!;
        expect((BEFORE + PIPED).slice(range.from, range.to)).toBe("leek");
        expect(table.range(1, 5)).toBeNull();
    });

    it("shows an escaped bar as a bar", () => {
        const { table } = new Note("| a |\n|---|\n| x \\| y |");
        expect(table.cell(1, 0)).toBe("x | y");
    });

    it("reads a bar after two backslashes as a separator, as the parser does", () => {
        expect(TableCells.split("| a\\\\| b |")).toEqual(["a\\\\", "b"]);
    });

    it("gives empty cells for a short row and keeps the count of a long one", () => {
        const { table } = new Note("| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |");
        expect(table.cell(1, 1)).toBe("");
        expect(table.cellCount(1)).toBe(1);
        expect(table.cellCount(2)).toBe(3);
        expect(table.cell(2, 2)).toBe("3");
    });
});

describe("setting a cell", () => {
    it("changes only the range of the cell", () => {
        const note = new Note(PIPED);
        const changes = note.table.setCell(1, 1, "chard");
        expect(changes).toEqual([{ ...note.table.range(1, 1)!, insert: "chard" }]);
        expect(note.after(changes)).toBe(PIPED.replace("leek", "chard"));
    });

    it("returns no change for the same value", () => {
        const { table } = new Note("| a \\| b | [[x\\|y]] |  |\n|-|-|-|");
        expect(table.setCell(0, 0, "a | b")).toEqual([]);
        expect(table.setCell(0, 0, "a \\| b")).toEqual([]);
        expect(table.setCell(0, 1, "[[x|y]]")).toEqual([]);
        expect(table.setCell(0, 2, " ")).toEqual([]);
    });

    it.each([
        ["x | y", "x \\| y"],
        ["x \\| y", "x \\| y"],
        ["`a|b`", "`a\\|b`"],
        ["[[beds/north|North]]", "[[beds/north\\|North]]"],
        ["a\\\\|b", "a\\\\\\|b"],
        ["one\r\ntwo\n\nthree", "one two three"],
    ])("saves %j as %j", (typed, saved) => {
        const note = new Note("| a | b |\n|---|---|\n| old | 2 |");
        const after = note.after(note.table.setCell(1, 0, typed));
        expect(after).toBe(`| a | b |\n|---|---|\n| ${saved} | 2 |`);
        expect(Parsed.rows(after)[1]).toHaveLength(2);
    });

    it.each(["|  |", "||"])("pads an empty cell written as %s", (empty) => {
        const note = new Note(`| a |\n|---|\n${empty}`);
        expect(note.after(note.table.setCell(1, 0, "x"))).toBe("| a |\n|---|\n| x |");
    });

    it("keeps the padding when the value is emptied", () => {
        const note = new Note("| a | b |\n|---|---|\n| 1 | 2 |");
        expect(note.after(note.table.setCell(1, 0, ""))).toBe("| a | b |\n|---|---|\n|  | 2 |");
    });

    it("keeps the next bar when a value ends with a backslash", () => {
        const note = new Note("|a|b|\n|-|-|\n|1|2|");
        const after = note.after(note.table.setCell(1, 0, "c:\\"));
        expect(Parsed.rows(after)[1]).toEqual(["c:\\", "2"]);
    });

    it.each([
        ["| a | b | c |\n|---|---|---|\n| 1 |", "| 1 |  | x |"],
        ["a | b | c\n--|--|--\n1", "1 |  | x"],
    ])("adds only what a short row misses", (text, row) => {
        const note = new Note(text);
        const after = note.after(note.table.setCell(1, 2, "x"));
        expect(after.split("\n")[2]).toBe(row);
        expect(after.split("\n").slice(0, 2)).toEqual(text.split("\n").slice(0, 2));
    });

    it("refuses a row or a column that is not there", () => {
        const { table } = new Note(PIPED);
        expect(table.setCell(3, 0, "x")).toEqual([]);
        expect(table.setCell(-1, 0, "x")).toEqual([]);
        expect(table.setCell(1, 3, "x")).toEqual([]);
    });

    it("keeps a table without outer bars in that form", () => {
        const note = new Note(BARE);
        expect(note.after(note.table.setCell(2, 1, "pea"))).toBe(BARE.replace("bean", "pea"));
        expect(note.after(note.table.setCell(1, 0, "west"))).toBe(BARE.replace("north", "west"));
    });

    it.each([
        [1, 0, "", "|  | leek"],
        [1, 1, "", "north |  |"],
        [1, 0, "-", "| - | leek"],
        [1, 0, "# 4", "| # 4 | leek"],
    ])("adds a bar where row %i column %i needs one for %j", (row, column, value, line) => {
        const note = new Note(BARE);
        const after = note.after(note.table.setCell(row, column, value));
        expect(after.split("\n")[2]).toBe(line);
        expect(Parsed.rows(after)[1]).toHaveLength(2);
    });
});

describe("rows", () => {
    it("adds an empty row after the divider and at the end", () => {
        const note = new Note(PIPED);
        const lines = PIPED.split("\n");
        expect(note.after(note.table.insertRow(1)).split("\n")).toEqual([
            ...lines.slice(0, 2),
            "|  |  |  |",
            ...lines.slice(2),
        ]);
        expect(note.after(note.table.insertRow(3))).toBe(`${PIPED}\n|  |  |  |`);
        expect(note.table.insertRow(0)).toEqual([]);
        expect(note.table.insertRow(4)).toEqual([]);
    });

    it("adds a row with the indent of the table", () => {
        const note = new Note("| a | b |\n  |---|---|\n  | 1 | 2 |");
        expect(note.after(note.table.insertRow(2))).toBe(
            "| a | b |\n  |---|---|\n  | 1 | 2 |\n  |  |  |",
        );
    });

    it("adds a row that the parser reads in a table without outer bars", () => {
        const note = new Note(BARE);
        const after = note.after(note.table.insertRow(2));
        expect(Parsed.rows(after)[2]).toEqual(["", ""]);
    });

    it("deletes a body row and never the head", () => {
        const note = new Note(PIPED);
        const lines = PIPED.split("\n");
        expect(note.after(note.table.deleteRow(1))).toBe([lines[0], lines[1], lines[3]].join("\n"));
        expect(note.after(note.table.deleteRow(2))).toBe(lines.slice(0, 3).join("\n"));
        expect(note.table.deleteRow(0)).toEqual([]);
        expect(note.table.deleteRow(3)).toEqual([]);
    });

    it("deletes the only body row", () => {
        const note = new Note("| a |\n|---|\n| 1 |");
        expect(note.after(note.table.deleteRow(1))).toBe("| a |\n|---|");
    });
});

describe("columns", () => {
    it.each([
        [0, ["|  | a | b |", "| --- |:--|--:|", "|  | 1 | 2 |"]],
        [1, ["| a |  | b |", "|:--| --- |--:|", "| 1 |  | 2 |"]],
        [2, ["| a | b |  |", "|:--|--:| --- |", "| 1 | 2 |  |"]],
    ])("adds column %i", (at, lines) => {
        const note = new Note("| a | b |\n|:--|--:|\n| 1 | 2 |");
        expect(note.after(note.table.insertColumn(at)).split("\n")).toEqual(lines);
    });

    it.each([0, 1, 2])("adds column %i to a table without outer bars", (at) => {
        const note = new Note(BARE);
        const after = note.after(note.table.insertColumn(at));
        const rows = Parsed.rows(BARE).map((row) => row.toSpliced(at, 0, ""));
        expect(Parsed.rows(after)).toEqual(rows);
        expect(after.split("\n")[1].startsWith("|")).toBe(false);
    });

    it.each([0, 1, 2])("deletes column %i", (column) => {
        const note = new Note(PIPED);
        const after = note.after(note.table.deleteColumn(column));
        expect(Parsed.rows(after)).toEqual(
            Parsed.rows(PIPED).map((row) => row.toSpliced(column, 1)),
        );
        const cells = TableCells.split(PIPED.split("\n")[1]);
        expect(TableCells.split(after.split("\n")[1])).toEqual(cells.toSpliced(column, 1));
    });

    it.each([
        ["a | b\n--|--\n1 | 2", 0],
        ["a | b\n--|--\n1 | 2", 1],
        ["a | b | c\n--|--|--\n1 |  | 3", 0],
        ["a | b | c\n--|--|--\n1 |  | 3", 2],
        ["a | b | c\n--|--|--\n1 | - | 3", 0],
        ["a | b\n--|--\n1", 0],
    ])("leaves a table after deleting from %j column %i", (text, column) => {
        const note = new Note(text);
        const after = note.after(note.table.deleteColumn(column));
        const rows = Parsed.rows(text).map((row) => {
            const left = row.toSpliced(column, 1);
            return left.length ? left : [""];
        });
        expect(Parsed.rows(after)).toEqual(rows);
    });

    it.each([
        ["a |     b | c\n--|-------|--\n1 |     2 | 3", "b | c\n-------|--\n2 | 3"],
        ["a |     b\n--|-------\n1 |     2", "| b |\n| ------- |\n| 2 |"],
        ["  a |     b | c\n  --|--|--\n  1 |     | 3", "  b | c\n  --|--\n  |     | 3"],
    ])("keeps the indent of the line when the first column of %j goes", (text, result) => {
        const note = new Note(text);
        const after = note.after(note.table.deleteColumn(0));
        expect(after).toBe(result);
        Parsed.rows(after);
    });

    it.each(["---", "-", ":--"])("keeps a table with the divider %s", (mark) => {
        for (const width of [2, 3, 5]) {
            const line = (cell: string) => Array<string>(width).fill(cell).join(" | ");
            const note = new Note([line("bed"), line(mark), line("pea")].join("\n"));
            const after = note.after(note.table.deleteColumn(0));
            expect(Parsed.rows(after)).toEqual([
                Array<string>(width - 1).fill("bed"),
                Array<string>(width - 1).fill("pea"),
            ]);
            // The divider gets an outer bar only where it needs one.
            if (width > 2 && mark !== "-")
                expect(after.split("\n")[1]).toBe(line(mark).slice(mark.length + 3));
        }
    });

    it.each([0, 1])("leaves no space after the bar that column %i leaves", (column) => {
        const note = new Note("a | b  \n--- | ---   \n1 | 2  ");
        const after = note.after(note.table.deleteColumn(column));
        const rows = column === 0 ? ["b", "---", "2"] : ["a ", "--- ", "1 "];
        expect(after).toBe(rows.map((cell) => `| ${cell} |`).join("\n"));
    });

    it.each(["===", "=", "--", "---"])("keeps the table when a lone cell becomes %s", (value) => {
        const note = new Note("a | b\n--|--\n1");
        const after = note.after(note.table.setCell(1, 0, value));
        expect(Parsed.rows(after)).toEqual([["a", "b"], [value]]);
    });

    it("keeps the last column", () => {
        const { table } = new Note("| a |\n|---|\n| 1 |");
        expect(table.deleteColumn(0)).toEqual([]);
        expect(new Note(PIPED).table.deleteColumn(3)).toEqual([]);
        expect(new Note(PIPED).table.insertColumn(4)).toEqual([]);
    });

    it("never loses the cells beyond the head", () => {
        const text = "| a | b |\n|---|---|\n| 1 | 2 | extra |\n| 3 |";
        const note = new Note(text);
        for (const changes of [
            note.table.insertColumn(0),
            note.table.insertColumn(2),
            note.table.deleteColumn(0),
            note.table.deleteColumn(1),
            note.table.setCell(1, 1, "x"),
            note.table.insertRow(1),
            note.table.sortBy(0, "descending"),
        ]) {
            expect(note.after(changes)).toContain("extra");
        }
        expect(note.after(note.table.insertColumn(2)).split("\n").slice(2)).toEqual([
            "| 1 | 2 |  | extra |",
            "| 3 |",
        ]);
    });
});

describe("sorting", () => {
    const LIST = [
        "| Name | Count |",
        "| ---- | ----- |",
        "| pea  | 10    |",
        "| Leek | 9     |",
        "| kale |       |",
        "| bean | -2.5  |",
        "| chard| 9     |",
    ].join("\n");

    const names = (text: string): string[] =>
        Parsed.rows(text)
            .slice(1)
            .map((row) => row[0]);

    it("sorts numbers as numbers, keeps equal rows in order and puts empty cells last", () => {
        const note = new Note(LIST);
        const up = note.after(note.table.sortBy(1, "ascending"));
        expect(names(up)).toEqual(["bean", "Leek", "chard", "pea", "kale"]);
        const down = note.after(note.table.sortBy(1, "descending"));
        expect(names(down)).toEqual(["pea", "Leek", "chard", "bean", "kale"]);
        expect(up.split("\n").slice(0, 2)).toEqual(LIST.split("\n").slice(0, 2));
    });

    it("sorts words without regard to case", () => {
        const note = new Note(LIST);
        expect(names(note.after(note.table.sortBy(0, "ascending")))).toEqual([
            "bean",
            "chard",
            "kale",
            "Leek",
            "pea",
        ]);
    });

    it("changes nothing when the rows are in order", () => {
        expect(new Note(PIPED).table.sortBy(2, "ascending")).toEqual([]);
    });
});

describe("made-up tables", () => {
    let seed = 7;
    const random = (limit: number): number => {
        seed = (seed * 48271) % 2147483647;
        return seed % limit;
    };
    const pick = (list: string[]): string => list[random(list.length)];
    const VALUES = [
        "",
        "kale",
        "a | b",
        "x\\|y",
        "[[n|m]]",
        "`|`",
        "9",
        "-",
        "end\\",
        "# 1",
    ].concat(["=", "===", "--", "---"]);
    const RAW = ["", "leek", "a \\| b", "10", "  "];
    // Text that is safe in a cell only after a bar.
    const MARKS = ["-", "=", "--", "===", "# 2"];
    const space = (): string => " ".repeat(random(9));

    const made = (): string => {
        const columns = 1 + random(4);
        const piped = columns === 1 || random(2) === 0;
        // Without outer bars, space before the first cell would be the indent of the line.
        const line = (cells: string[]): string => {
            const padded = cells.map((cell, index) => {
                return (piped || index ? space() : "") + cell + space();
            });
            return piped ? `|${padded.join("|")}|` : padded.join("|");
        };
        const row = (count: number): string =>
            line(
                Array.from({ length: count }, (_, index) => {
                    if (piped) return pick([...RAW, ...MARKS]).trim();
                    // Without outer bars an end cell cannot be empty.
                    if (index === 0) return pick(RAW).trim() || "fig";
                    const text = pick([...RAW, ...MARKS]).trim();
                    return text || (index === count - 1 ? "fig" : "");
                }),
            );
        const divider = line(
            Array.from({ length: columns }, (_, index) => {
                const marks = ["---", ":-:", "--:", ":--", "-"];
                // A lone dash and a space at the start of a line is a list.
                return pick(!piped && index === 0 ? marks.slice(0, 4) : marks);
            }),
        );
        const body = Array.from({ length: random(4) }, () =>
            row(piped || columns > 1 ? 1 + random(columns + 1) : columns),
        );
        return [row(columns), divider, ...body].join("\n");
    };

    // Rows with empty cells added up to one past the head.
    const filled = (rows: string[][], width: number): string[][] =>
        rows.map((cells) => [...cells, ...Array<string>(width + 1).fill("")].slice(0, width + 1));

    it("sets one cell and leaves all others as they are", () => {
        for (let round = 0; round < 400; round += 1) {
            const text = made();
            const note = new Note(text);
            const r = random(note.table.rowCount);
            const c = random(note.table.columnCount);
            const value = pick(VALUES);
            const changes = note.table.setCell(r, c, value);
            const after = note.after(changes);
            const context = JSON.stringify({ text, r, c, value });
            const expected = Parsed.rows(text);
            while (expected[r].length <= c) expected[r].push("");
            expected[r][c] = value.replaceAll("\\|", "|");
            const read = Parsed.rows(after);
            while (read[r].length <= c) read[r].push("");
            expect(read, context).toEqual(expected);
            // Outside the changed line nothing moves, and inside it only this cell does.
            const lines = text.split("\n");
            const changed = after.split("\n");
            const at = r === 0 ? 0 : r + 1;
            expect(changed.toSpliced(at, 1), context).toEqual(lines.toSpliced(at, 1));
            const span = TableCells.parts(lines[at]).cells[c];
            if (span && changes.length) {
                expect(changed[at].startsWith(lines[at].slice(0, span.slotFrom)), context).toBe(
                    true,
                );
                expect(changed[at].endsWith(lines[at].slice(span.slotTo)), context).toBe(true);
            }
        }
    });

    it("leaves one table after each row and column action", () => {
        for (let round = 0; round < 600; round += 1) {
            const text = made();
            const note = new Note(text);
            const width = note.table.columnCount;
            const column = random(width);
            const context = JSON.stringify({ text, column });
            const full = filled(Parsed.rows(text), width);
            const read = (changes: TableChange[]): string[][] => {
                const after = note.after(changes);
                try {
                    return filled(Parsed.rows(after), width);
                } catch {
                    throw new Error(`not one table: ${JSON.stringify(after)} from ${context}`);
                }
            };
            const columns = (edit: (row: string[]) => void): string[][] =>
                filled(
                    full.map((cells) => {
                        const row = [...cells];
                        edit(row);
                        return row;
                    }),
                    width,
                );

            expect(read(note.table.insertColumn(column)), context).toEqual(
                columns((row) => row.splice(column, 0, "")),
            );
            if (width > 1) {
                expect(read(note.table.deleteColumn(column)), context).toEqual(
                    columns((row) => row.splice(column, 1)),
                );
            }
            const at = 1 + random(note.table.rowCount);
            expect(read(note.table.insertRow(at)), context).toEqual(
                full.toSpliced(at, 0, Array<string>(width + 1).fill("")),
            );
            if (note.table.rowCount > 1) {
                const row = 1 + random(note.table.rowCount - 1);
                expect(read(note.table.deleteRow(row)), context).toEqual(full.toSpliced(row, 1));
            }
            const sorted = read(note.table.sortBy(column, random(2) ? "ascending" : "descending"));
            expect(sorted[0], context).toEqual(full[0]);
            expect(sorted.map(String).sort(), context).toEqual(full.map(String).sort());
        }
    });
});
