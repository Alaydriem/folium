interface Grid {
    // The ids say which column and row is which, whatever the text in them.
    columns: number[];
    rows: number[];
    cells: Map<string, string>;
}

/**
 * A made-up note with a few tables, and random changes to it as another device makes them. One cell
 * is chosen, and it stays known through the changes.
 */
export class GardenNotes {
    // Few words, so that rows and tables often look alike.
    private static readonly WORDS = ["Bean", "Leek", "Kale", "Dill", "North", "South", ""];
    private static readonly UNIQUE = "Sorrel";

    #state: number;
    #next = 0;
    #tables: Grid[] = [];
    #chosen: { grid: Grid; row: number; column: number } | null = null;

    constructor(seed: number) {
        this.#state = seed;
        const count = 2 + this.#below(2);
        for (let made = 0; made < count; made += 1) this.#tables.push(this.#grid());
    }

    // Puts a text of its own in one cell and says where that cell is.
    choose(): { table: number; row: number; column: number } {
        const table = this.#below(this.#tables.length);
        const grid = this.#tables[table];
        const row = this.#below(grid.rows.length);
        const column = this.#below(grid.columns.length);
        this.#chosen = { grid, row: grid.rows[row], column: grid.columns[column] };
        grid.cells.set(this.#key(this.#chosen.row, this.#chosen.column), GardenNotes.UNIQUE);
        return { table, row, column };
    }

    text(): string {
        const tables = this.#tables.map((grid) => this.#draw(grid));
        return `Garden\n\n${tables.join("\n\nThen\n\n")}\n\nEnd`;
    }

    // The text with the letters added to the chosen cell, or the text as it is when it is gone.
    typed(letters: string): string {
        const { grid, row, column } = this.#chosen!;
        const key = this.#key(row, column);
        const old = grid.cells.get(key)!;
        const gone =
            !this.#tables.includes(grid) ||
            !grid.rows.includes(row) ||
            !grid.columns.includes(column);
        if (gone) return this.text();
        grid.cells.set(key, `${old}${letters}`);
        const text = this.text();
        grid.cells.set(key, old);
        return text;
    }

    change(): void {
        const count = 1 + this.#below(3);
        for (let made = 0; made < count; made += 1) this.#one();
    }

    #one(): void {
        const tables = this.#tables;
        const grid = tables[this.#below(tables.length)];
        if (!grid) return;
        const at = (list: unknown[]) => this.#below(list.length);
        const move = <T>(list: T[], from: number) => {
            const [item] = list.splice(from, 1);
            list.splice(this.#below(list.length + 1), 0, item);
        };
        switch (this.#below(9)) {
            case 0:
                tables.splice(tables.indexOf(grid), 1);
                break;
            case 1:
                tables.splice(at(tables), 0, this.#grid());
                break;
            case 2:
                if (grid.rows.length > 1)
                    grid.rows.splice(1 + this.#below(grid.rows.length - 1), 1);
                break;
            case 3: {
                const row = this.#row(grid.columns);
                grid.rows.splice(1 + at(grid.rows), 0, row.id);
                row.cells.forEach(([key, value]) => grid.cells.set(key, value));
                break;
            }
            case 4:
                if (grid.rows.length > 2) {
                    const [row] = grid.rows.splice(1 + this.#below(grid.rows.length - 1), 1);
                    grid.rows.splice(1 + at(grid.rows), 0, row);
                }
                break;
            case 5:
                if (grid.columns.length > 1) grid.columns.splice(at(grid.columns), 1);
                break;
            case 6:
                move(grid.columns, at(grid.columns));
                break;
            case 7: {
                // A column gets a name of its own, or a new column comes.
                const column = this.#next++;
                if (this.#below(2)) {
                    const old = grid.columns[at(grid.columns)];
                    grid.cells.set(this.#key(grid.rows[0], old), `Head ${column}`);
                } else {
                    grid.columns.splice(at(grid.columns), 0, column);
                    grid.cells.set(this.#key(grid.rows[0], column), `Head ${column}`);
                    for (const row of grid.rows.slice(1)) {
                        grid.cells.set(this.#key(row, column), this.#word());
                    }
                }
                break;
            }
            default: {
                // A cell gets a text that no other cell has.
                const row = grid.rows[1 + this.#below(grid.rows.length - 1)];
                if (row === undefined) return;
                const column = grid.columns[at(grid.columns)];
                grid.cells.set(this.#key(row, column), `Note ${this.#next++}`);
            }
        }
    }

    #grid(): Grid {
        const columns = Array.from({ length: 2 + this.#below(2) }, () => this.#next++);
        const head = this.#next++;
        const cells = new Map<string, string>();
        // Often the same names as another table has.
        const names = this.#below(2) ? ["Plant", "Bed", "Sun"] : ["Seed", "Jar", "Lid"];
        columns.forEach((column, index) => cells.set(this.#key(head, column), names[index]));
        const rows = [head];
        const count = 1 + this.#below(3);
        for (let made = 0; made < count; made += 1) {
            const row = this.#row(columns);
            rows.push(row.id);
            row.cells.forEach(([key, value]) => cells.set(key, value));
        }
        return { columns, rows, cells };
    }

    #row(columns: number[]): { id: number; cells: [string, string][] } {
        const id = this.#next++;
        return { id, cells: columns.map((column) => [this.#key(id, column), this.#word()]) };
    }

    #draw({ columns, rows, cells }: Grid): string {
        const line = (row: number) =>
            `| ${columns.map((column) => cells.get(this.#key(row, column))!).join(" | ")} |`;
        const divider = `|${" --- |".repeat(columns.length)}`;
        return [line(rows[0]), divider, ...rows.slice(1).map(line)].join("\n");
    }

    #key(row: number, column: number): string {
        return `${row}:${column}`;
    }

    #word(): string {
        return GardenNotes.WORDS[this.#below(GardenNotes.WORDS.length)];
    }

    #below(limit: number): number {
        this.#state = (this.#state * 48271) % 2147483647;
        return this.#state % limit;
    }
}
