import { TableCells, type TableParts, type TableSpan } from "./TableCells";

// A change to the note, in the form that CodeMirror takes.
export interface TableChange {
    from: number;
    to: number;
    insert: string;
}

export type SortDirection = "ascending" | "descending";

interface TableLine extends TableParts {
    // The place of the line in the note.
    at: number;
    text: string;
}

/**
 * The text of one table, and the changes that edit it. Row 0 is the head; the divider line is not a
 * row. No action changes anything itself: each gives the changes to make, all of them against the
 * text that was read, and none when there is nothing to do or the action is refused.
 */
export class TableText {
    // Text that starts a block of its own when it begins a line with no bar before it.
    private static readonly BLOCK =
        /^(#{1,6}([ \t]|$)|(=+|-+)[ \t]*$|>|[-+*]([ \t]|$)|\d{1,9}[.)]([ \t]|$)|```|~~~|<|([-*_][ \t]*){3,}$)/;
    private static readonly NUMBER = /^[+-]?((\d{1,3}(,\d{3})+|\d+)(\.\d+)?|\.\d+)$/;
    private static readonly WORDS = new Intl.Collator(undefined, {
        numeric: true,
        sensitivity: "base",
    });

    private constructor(
        private readonly head: TableLine,
        private readonly divider: TableLine,
        private readonly body: TableLine[],
    ) {}

    // `text` is the whole of one table and `from` its place in the note.
    static read(text: string, from: number): TableText {
        let at = from;
        // Space at the end of the last line stays part of it; only a last line break goes.
        const lines = text
            .replace(/\n\s*$/, "")
            .split("\n")
            .map((line): TableLine => {
                const read = { ...TableCells.parts(line), at, text: line };
                at += line.length + 1;
                return read;
            });
        return new TableText(lines[0], lines[1], lines.slice(2));
    }

    // What a cell reads as after `value` was written to it.
    static shown(value: string): string {
        return TableText.#escape(value).replaceAll("\\|", "|");
    }

    // One line of text, with a backslash before each bar that has none.
    static #escape(value: string): string {
        return value
            .replace(/[\r\n]+/g, " ")
            .trim()
            .replace(/\\*\|/g, (found) => (found.length % 2 ? `\\${found}` : found));
    }

    // The head and the body rows.
    get rowCount(): number {
        return this.body.length + 1;
    }

    get columnCount(): number {
        return this.head.cells.length;
    }

    // A row can have fewer cells than the head, or more.
    cellCount(row: number): number {
        return this.#row(row)?.cells.length ?? 0;
    }

    cell(row: number, column: number): string {
        const line = this.#row(row);
        const span = line?.cells[column];
        return line && span ? this.#raw(line, span).replaceAll("\\|", "|") : "";
    }

    // The place of the text of a cell in the note, or null when the row has no such cell.
    range(row: number, column: number): { from: number; to: number } | null {
        const line = this.#row(row);
        const span = line?.cells[column];
        return line && span ? { from: line.at + span.from, to: line.at + span.to } : null;
    }

    // `value` is the Markdown of the cell as typed. A bar in it is escaped.
    setCell(row: number, column: number, value: string): TableChange[] {
        const line = this.#row(row);
        if (!line || column < 0 || column >= Math.max(this.columnCount, line.cells.length)) {
            return [];
        }
        const saved = TableText.#escape(value);
        const span = line.cells[column];
        if (saved === (span ? this.#raw(line, span) : "")) return [];
        if (!span) return [this.#append(line, column, saved)];

        const bare = column === 0 && !line.leading;
        const last = column === line.cells.length - 1 && !line.trailing;
        // Without its bar, an empty cell at an end of a line is no cell at all.
        if (!saved && (bare || last)) {
            const insert = `${bare ? "|" : ""}  ${last ? "|" : ""}`;
            return [this.#change(line, span.slotFrom, span.slotTo, insert)];
        }
        const lead = bare && TableText.BLOCK.test(saved) ? "| " : "";
        // A backslash directly before a bar would take the bar into the cell.
        const room = (to: number) => (saved.endsWith("\\") && line.text[to] === "|" ? " " : "");
        if (span.from === span.to) {
            const insert = `${lead || " "}${saved} `;
            return [this.#change(line, span.slotFrom, span.slotTo, insert)];
        }
        return [this.#change(line, span.from, span.to, lead + saved + room(span.to))];
    }

    // The new row is empty and becomes row `at`. No row goes above the head.
    insertRow(at: number): TableChange[] {
        if (at < 1 || at > this.rowCount) return [];
        const before = at === 1 ? this.divider : this.body[at - 2];
        // An empty row needs its outer bars, also in a table that has none.
        const row = `\n${this.#indent()}|${"  |".repeat(this.columnCount)}`;
        return [this.#change(before, before.text.length, before.text.length, row)];
    }

    deleteRow(row: number): TableChange[] {
        if (row < 1 || row >= this.rowCount) return [];
        const line = this.body[row - 1];
        const before = row === 1 ? this.divider : this.body[row - 2];
        return [
            { from: before.at + before.text.length, to: line.at + line.text.length, insert: "" },
        ];
    }

    // The new column is empty and becomes column `at`.
    insertColumn(at: number): TableChange[] {
        if (at < 0 || at > this.columnCount) return [];
        return this.#lines().flatMap((line) => {
            const count = line.cells.length;
            // A short row already reads as empty there.
            if (at > count || (at === count && count < this.columnCount)) return [];
            const text = line === this.divider ? "---" : "";
            const cell = text ? ` ${text} ` : "  ";
            if (at < count) {
                const from = line.cells[at].slotFrom;
                if (at > 0 || line.leading) return [this.#change(line, from, from, `${cell}|`)];
                const insert = text ? `${text} | ` : "|  | ";
                return [this.#change(line, from, from, insert)];
            }
            let insert = `${cell}|`;
            if (!line.trailing) insert = text ? ` | ${text}` : " |  |";
            return [this.#change(line, line.end, line.end, insert)];
        });
    }

    // The last column stays.
    deleteColumn(column: number): TableChange[] {
        if (column < 0 || column >= this.columnCount || this.columnCount === 1) return [];
        return this.#lines().flatMap((line) => this.#removeCell(line, column));
    }

    // Moves the body rows as whole lines. Empty cells go last in both directions.
    sortBy(column: number, direction: SortDirection): TableChange[] {
        if (column < 0 || column >= this.columnCount) return [];
        const sign = direction === "ascending" ? 1 : -1;
        const sorted = this.body
            .map((line, index) => ({ line, key: this.cell(index + 1, column) }))
            .sort((a, b) => {
                if (!a.key || !b.key) return Number(!a.key) - Number(!b.key);
                return sign * this.#compare(a.key, b.key);
            });
        return this.body.flatMap((line, index) => {
            const { text } = sorted[index].line;
            return text === line.text ? [] : [this.#change(line, 0, line.text.length, text)];
        });
    }

    /** The order that the rows have now by one column, or null when it is none of the two. */
    order(column: number): SortDirection | null {
        const orders: SortDirection[] = ["ascending", "descending"];
        return orders.find((order) => this.sortBy(column, order).length === 0) ?? null;
    }

    #row(row: number): TableLine | undefined {
        return row === 0 ? this.head : this.body[row - 1];
    }

    #lines(): TableLine[] {
        return [this.head, this.divider, ...this.body];
    }

    // The text of the first line can start after its indent, so the divider gives it.
    #indent(): string {
        return this.divider.text.slice(0, this.divider.indent);
    }

    #raw(line: TableLine, span: TableSpan): string {
        return line.text.slice(span.from, span.to);
    }

    #change(line: TableLine, from: number, to: number, insert: string): TableChange {
        return { from: line.at + from, to: line.at + to, insert };
    }

    // Adds what a short row misses to reach `column`.
    #append(line: TableLine, column: number, saved: string): TableChange {
        const missing = column - line.cells.length;
        const insert = line.trailing
            ? `${"  |".repeat(missing)} ${saved} |`
            : ` |${"  |".repeat(missing)} ${saved}`;
        return this.#change(line, line.end, line.end, insert);
    }

    #removeCell(line: TableLine, column: number): TableChange[] {
        const { cells, leading, trailing } = line;
        const count = cells.length;
        if (column >= count) return [];
        if (count === 1) return [this.#change(line, line.indent, line.end, "|  |")];
        const first = column === 0;
        const last = column === count - 1;
        // One cell with no bar is not a table line.
        const alone = count === 2 && !leading && !trailing;
        // The cell that comes to an end of the line with no bar there.
        const edge =
            first && !leading ? cells[1] : last && !trailing ? cells[column - 1] : undefined;
        const text = edge ? this.#raw(line, edge) : "";
        // The divider always starts with dashes; only a lone one before a space makes a list.
        const starts = (next: TableSpan) =>
            line === this.divider
                ? /^-[ \t]/.test(line.text.slice(next.from))
                : TableText.BLOCK.test(text);
        const bar = !!edge && (!text || (first && starts(edge)));

        let change: TableChange;
        if (last) {
            const insert = alone ? " |" : bar ? "|" : "";
            change = this.#change(line, cells[column].slotFrom - 1, cells[column].slotTo, insert);
        } else {
            const next = cells[column + 1];
            const insert = bar || alone ? (text ? "| " : "|") : "";
            // With no bar before it, space before the next text would become the indent.
            const to = first && !leading && !(bar && !text) ? next.from : next.slotFrom;
            change = this.#change(line, cells[column].slotFrom, to, insert);
        }
        if (!alone) return [change];
        // A divider with space after its last bar is not a divider, so the space goes.
        const rest = line.text.length;
        if (!last) return [change, this.#change(line, line.end, rest, " |")];
        const open = this.#change(line, line.indent, line.indent, "| ");
        return [open, { ...change, to: line.at + rest }];
    }

    #compare(a: string, b: string): number {
        const numbers = [a, b].map((key) =>
            TableText.NUMBER.test(key) ? Number(key.replaceAll(",", "")) : null,
        );
        const [first, second] = numbers;
        if (first !== null && second !== null) return first - second;
        // Numbers come before words.
        if (first !== null || second !== null) return first !== null ? -1 : 1;
        return TableText.WORDS.compare(a, b);
    }
}
