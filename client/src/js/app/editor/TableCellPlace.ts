import type { CellPosition, TableBlock } from "./TableBlock";

/**
 * Where the cell of one table is after a change that was made somewhere else. A sync is one change
 * from its first difference to its last one, which can cover whole tables, so the text of a table,
 * of its columns and of its rows says which one is which, and never its place in the note. Where
 * the text does not say it for sure, the cell is gone.
 */
export class TableCellPlace {
    /** `before` is all tables as they were, with `old` among them, and `blocks` all as they are. */
    static follow(
        old: TableBlock,
        before: readonly TableBlock[],
        blocks: readonly TableBlock[],
        { row, column }: CellPosition,
    ): (CellPosition & { at: number }) | null {
        const place = TableCellPlace.#place(old, before, blocks, { row, column });
        if (!place) return null;
        // A text that is still in the tables but not in this cell went somewhere else.
        const text = old.read().cell(row, column);
        const count = (tables: readonly TableBlock[]) =>
            tables.flatMap((table) => table.rows().flat()).filter((cell) => cell === text).length;
        const elsewhere =
            !!text &&
            place.block.read().cell(place.row, place.column) !== text &&
            count(blocks) >= count(before);
        return elsewhere ? null : { at: place.block.from, row: place.row, column: place.column };
    }

    static #place(
        old: TableBlock,
        before: readonly TableBlock[],
        blocks: readonly TableBlock[],
        { row, column }: CellPosition,
    ): (CellPosition & { block: TableBlock }) | null {
        const block = TableCellPlace.#table(old, before, blocks);
        if (!block) return null;
        const was = old.rows();
        const now = block.rows();
        if (JSON.stringify(was) === JSON.stringify(now)) return { block, row, column };
        const columns = TableCellPlace.#columns(was, now);
        const to = columns[column];
        if (to === null) return null;
        if (row === 0) return { block, row, column: to };
        const found = TableCellPlace.#row(was.slice(1), now.slice(1), columns, row - 1, column);
        return found === null ? null : { block, row: found + 1, column: to };
    }

    static #table(
        old: TableBlock,
        before: readonly TableBlock[],
        blocks: readonly TableBlock[],
    ): TableBlock | null {
        const twins = before.filter((other) => other.text === old.text);
        const equal = blocks.filter((block) => block.text === old.text);
        // Equal tables are told apart by their order, which says nothing when one of them went.
        if (equal.length > 0) {
            return equal.length === twins.length ? equal[twins.indexOf(old)] : null;
        }
        if (twins.length > 1) return null;

        // The table was changed. It is one that no old table has the text of, it has a column name
        // and most of the rows' text of this one, and it looks like this one more than like any
        // other that was changed or that went.
        const cells = (block: TableBlock) => block.rows().flat().filter(Boolean);
        const mine = cells(old);
        const texts = new Set(before.map((other) => other.text));
        const still = new Set(blocks.map((block) => block.text));
        const rivals = before.filter((other) => other !== old && !still.has(other.text));
        const changed = blocks
            .filter((block) => !texts.has(block.text))
            .map((block) => ({ block, score: TableCellPlace.#shared(mine, cells(block)) }))
            .sort((a, b) => b.score - a.score);
        const [best, next] = changed;
        if (!best || next?.score === best.score) return null;
        const names = (block: TableBlock) => block.rows()[0].filter(Boolean);
        const rows = (block: TableBlock) => block.rows().slice(1).flat().filter(Boolean);
        const body = rows(old);
        if (TableCellPlace.#shared(names(old), names(best.block)) === 0) return null;
        if (TableCellPlace.#shared(body, rows(best.block)) * 2 <= body.length) return null;
        const found = cells(best.block);
        const taken = rivals.some(
            (rival) => TableCellPlace.#shared(cells(rival), found) >= best.score,
        );
        return taken ? null : best.block;
    }

    // How many texts the two lists both have, each as often as it is in both.
    static #shared(a: readonly string[], b: readonly string[]): number {
        const left = b.filter(Boolean);
        return a.filter((text) => {
            const at = text ? left.indexOf(text) : -1;
            if (at >= 0) left.splice(at, 1);
            return at >= 0;
        }).length;
    }

    // Where each old column is now.
    static #columns(before: string[][], after: string[][]): (number | null)[] {
        const [names, next] = [before[0], after[0]];
        const whole = (rows: string[][]) =>
            rows[0].map((_, column) => JSON.stringify(rows.map((cells) => cells[column])));
        const [was, now] = [whole(before), whole(after)];
        const once = (list: string[], text: string) =>
            list.indexOf(text) === list.lastIndexOf(text);
        const found = names.map((name, column) => {
            // A name that only one column has says it, wherever the column went.
            if (name && once(names, name) && next.includes(name)) {
                return once(next, name) ? next.indexOf(name) : null;
            }
            const same = now.indexOf(was[column]);
            return same >= 0 && once(was, was[column]) && once(now, was[column]) ? same : null;
        });

        // A column with a new name, or with a name that others have too, is at its old place when
        // the rows say so and no other column has as much of it.
        const body = (rows: string[][], column: number) =>
            rows.slice(1).map((cells) => cells[column]);
        return found.map((to, column) => {
            if (to !== null || names.length !== next.length || found.includes(column)) return to;
            const name = names[column];
            if (next[column] !== name && name && next.includes(name)) return null;
            const mine = body(before, column);
            const score = TableCellPlace.#shared(mine, body(after, column));
            const other = next.some(
                (_, at) =>
                    at !== column &&
                    !found.includes(at) &&
                    TableCellPlace.#shared(mine, body(after, at)) >= score,
            );
            return score * 2 > mine.filter(Boolean).length && !other ? column : null;
        });
    }

    // Both lists are body rows.
    static #row(
        before: string[][],
        after: string[][],
        columns: (number | null)[],
        row: number,
        column: number,
    ): number | null {
        const pairs = columns.flatMap((to, from) => (to === null ? [] : [[from, to]]));
        const was = before.map((cells) => JSON.stringify(pairs.map(([from]) => cells[from])));
        const now = after.map((cells) => JSON.stringify(pairs.map(([, to]) => cells[to])));
        const mine = was[row];
        const twins = was.flatMap((text, at) => (text === mine ? [at] : []));
        const equal = now.flatMap((text, at) => (text === mine ? [at] : []));
        // A row that did not change is found wherever it went.
        if (equal.length > 0) {
            return equal.length === twins.length ? equal[twins.indexOf(row)] : null;
        }
        if (twins.length > 1) return null;
        const free = after.map((_, at) => at).filter((at) => !was.includes(now[at]));

        // The first cell names the row.
        const first = columns[0];
        const name = before[row][0];
        if (first !== null && name) {
            const named = after.flatMap((cells, at) => (cells[first] === name ? [at] : []));
            const alone = before.filter((cells) => cells[0] === name).length === 1;
            if (alone && named.length === 1 && free.includes(named[0])) return named[0];
        }

        // Else two or more cells have to say it, and they say it of no other row that changed.
        const others = pairs.filter(([from]) => from !== column && before[row][from]);
        const count = (old: number, at: number) =>
            others.filter(([from, to]) => before[old][from] === after[at][to]).length;
        const scored = free
            .map((at) => ({ at, score: count(row, at) }))
            .sort((a, b) => b.score - a.score);
        const [best, next] = scored;
        if (!best || best.score < 2 || best.score * 2 <= others.length) return null;
        if (next?.score === best.score) return null;
        const taken = before.some(
            (_, old) => old !== row && !now.includes(was[old]) && count(old, best.at) >= best.score,
        );
        return taken ? null : best.at;
    }
}
