import { syntaxTree } from "@codemirror/language";
import { Transaction, type ChangeDesc, type Text, type TransactionSpec } from "@codemirror/state";
import { ParsedState } from "./ParsedState";
import type { CellPosition, TableBlock } from "./TableBlock";

type Change = { from: number; to: number; insert: string };

/** What an edit beside a drawn table must not do to the text that is not on the screen. */
export class TableGuard {
    // The line ends that can keep text apart from a table, the fewest first.
    private static readonly APART = ["", "\n", "\n\n"]
        .flatMap((before) => ["", "\n", "\n\n"].map((after) => [before, after] as const))
        .sort((a, b) => a.join("").length - b.join("").length)
        .slice(1);

    /**
     * The edit to make in place of this one. `open` gives the spec that opens a cell of the table
     * that starts at `at`, which stands in for a Backspace or a Delete that would take text of it.
     */
    static filter(
        made: Transaction,
        blocks: readonly TableBlock[],
        open: (at: number, cell: CellPosition) => TransactionSpec,
    ): Transaction | TransactionSpec | readonly TransactionSpec[] {
        if (blocks.length === 0) return made;
        if (made.isUserEvent("format")) {
            const spec = TableGuard.#command(made, blocks);
            return spec === made ? TableGuard.#whole(made, blocks, open) : spec;
        }
        const deletes = made.isUserEvent("delete");
        if (!deletes && !made.isUserEvent("input")) return made;
        // Chosen words are an edit that the person can see.
        if (!TableGuard.#chosen(made)) {
            const kept = deletes
                ? TableGuard.#keep(made, blocks, open)
                : TableGuard.#apart(made, blocks);
            if (kept !== made) return kept;
        }
        return TableGuard.#whole(made, blocks, open);
    }

    static #chosen(made: Transaction): boolean {
        return made.startState.selection.ranges.some((one) => !one.empty);
    }

    static #changes(made: Transaction): Change[] {
        const found: Change[] = [];
        made.changes.iterChanges((from, to, _a, _b, insert) => {
            found.push({ from, to, insert: insert.toString() });
        });
        return found;
    }

    // A command leaves a table with a line of widths as it is, that line with it, and writes
    // nothing at an edge of a table. Into another table it writes only where the table is part of
    // the chosen text.
    static #command(
        made: Transaction,
        blocks: readonly TableBlock[],
    ): Transaction | TransactionSpec {
        const { doc, selection } = made.startState;
        const changes = TableGuard.#changes(made);
        const kept = changes.filter(
            (change) =>
                !blocks.some((block) => {
                    const { from, to } = change;
                    const edge = from === to && (from === block.from || from === block.to);
                    const seen = selection.ranges.some(
                        (one) => !one.empty && one.from < block.to && one.to > block.from,
                    );
                    if (edge && !seen) return true;
                    const reached = from <= block.to && to >= block.from;
                    const widths = block.from < block.start;
                    return widths && reached && !TableGuard.#stays(doc, block, change);
                }),
        );
        if (kept.length === changes.length) return made;
        if (!TableGuard.#chosen(made)) return {};
        // The selection of the command belongs to all of its changes, so it does not come along.
        return { changes: kept, userEvent: made.annotation(Transaction.userEvent) };
    }

    // True when the lines of the block are the same lines after the change.
    static #stays(doc: Text, block: TableBlock, { from, to, insert }: Change): boolean {
        const start = doc.lineAt(Math.min(from, block.from)).from;
        const end = doc.lineAt(Math.max(to, block.to)).to;
        const lines = `\n${doc.sliceString(block.from, block.to)}\n`;
        const count = (text: string) => `\n${text}\n`.split(lines).length;
        const after = doc.sliceString(start, from) + insert + doc.sliceString(to, end);
        return count(after) >= count(doc.sliceString(start, end));
    }

    // True when a table that the changes do not reach into is no longer the same table after
    // them, which is so when the text beside it became a part of it.
    static #damages(
        made: Transaction,
        blocks: readonly TableBlock[],
        changes: ChangeDesc,
        after: () => Transaction["state"],
    ): boolean {
        const { doc } = made.startState;
        const near: TableBlock[] = [];
        for (const block of blocks) {
            let inside = false;
            let beside = false;
            changes.iterChangedRanges((from, to) => {
                if (from < block.to && to > block.from) inside = true;
                else if (to <= block.from) beside ||= !doc.sliceString(to, block.from).trim();
                else if (from >= block.to) beside ||= !doc.sliceString(block.to, from).trim();
            });
            if (beside && !inside) near.push(block);
        }
        if (near.length === 0) return false;
        const state = after();
        return near.some((block) => {
            const start = changes.mapPos(block.start, 1);
            const end = changes.mapPos(block.to, -1);
            // The line under the table tells whether it ends where it did.
            // The tables have read the new state to its end by now, so it is never without one.
            const parsed = ParsedState.of(state);
            if (!parsed) return false;
            const node = syntaxTree(parsed).topNode.childAfter(start);
            return !(
                node?.name === "Table" &&
                state.doc.lineAt(node.from).from === start &&
                state.doc.lineAt(node.to).to === end
            );
        });
    }

    // No edit beside a table makes text a part of it. Such an edit leaves the line ends that keep
    // the two apart.
    static #whole(
        made: Transaction,
        blocks: readonly TableBlock[],
        open: (at: number, cell: CellPosition) => TransactionSpec,
    ): Transaction | TransactionSpec {
        if (!TableGuard.#damages(made, blocks, made.changes, () => made.state)) return made;
        const changes = TableGuard.#changes(made);
        if (changes.length !== 1) return {};
        const [{ from, to, insert }] = changes;
        const { startState } = made;
        const deletes = made.isUserEvent("delete");
        // Backspace and Delete over nothing but empty space change no text.
        if (deletes && !TableGuard.#chosen(made) && !startState.sliceDoc(from, to).trim()) {
            const block = blocks.find((found) => found.to === from);
            if (block) {
                const table = block.read();
                const cell = { row: table.rowCount - 1, column: table.columnCount - 1 };
                return open(block.from, cell);
            }
            const back = startState.selection.main.head === to;
            return back ? { selection: { anchor: from }, userEvent: "select" } : {};
        }
        const userEvent = made.annotation(Transaction.userEvent);
        for (const [before, after] of TableGuard.APART) {
            const change = { from, to, insert: before + insert + after };
            const spec = startState.update({ changes: change, filter: false });
            if (TableGuard.#damages(made, blocks, spec.changes, () => spec.state)) continue;
            const anchor = from + (insert ? before.length + insert.length : 0);
            return { changes: change, selection: { anchor }, userEvent, scrollIntoView: true };
        }
        // Line ends do not help, such as under the start of a block of code, which stays as typed.
        return made;
    }

    // Backspace and Delete at a table open its last or its first cell. What other cursors delete
    // goes as it would.
    static #keep(
        made: Transaction,
        blocks: readonly TableBlock[],
        open: (at: number, cell: CellPosition) => TransactionSpec,
    ): Transaction | TransactionSpec {
        const { doc, selection } = made.startState;
        const hits: { block: TableBlock; cell: CellPosition }[] = [];
        const others: { from: number; to: number; insert: string }[] = [];
        made.changes.iterChanges((from, to, _a, _b, insert) => {
            const block = blocks.find(
                (found) =>
                    (from < found.to && to > found.from) ||
                    // A line end that goes would join the line beside the table to it.
                    (to === found.from && from === to - 1 && doc.lineAt(from).length > 0) ||
                    (from === found.to && to === from + 1 && doc.lineAt(to).length > 0),
            );
            if (!block) {
                others.push({ from, to, insert: insert.toString() });
                return;
            }
            const table = block.read();
            // The side of the table that the cursor of this change is on.
            const cursor = selection.ranges.find(({ head }) => head === from || head === to);
            const first = (cursor ?? selection.main).head <= block.from;
            const cell = {
                row: first ? 0 : table.rowCount - 1,
                column: first ? 0 : table.columnCount - 1,
            };
            hits.push({ block, cell });
        });
        if (hits.length === 0) return made;
        const [{ block, cell }] = hits;
        if (others.length === 0) return open(block.from, cell);
        const changes = made.startState.changes(others);
        const after = () => made.startState.update({ changes, filter: false }).state;
        if (TableGuard.#damages(made, blocks, changes, after)) return open(block.from, cell);
        return {
            ...open(changes.mapPos(block.from), cell),
            changes,
            userEvent: made.annotation(Transaction.userEvent),
        };
    }

    // Words that are typed against a table would become a part of it, so they get a line apart.
    // The edit stays as it is, and the line ends come after it.
    static #apart(
        made: Transaction,
        blocks: readonly TableBlock[],
    ): Transaction | readonly TransactionSpec[] {
        const found = TableGuard.#changes(made);
        if (found.length !== 1) return made;
        const [{ from, to, insert }] = found;
        if (from !== to || !insert.trim()) return made;
        const line = made.startState.doc.lineAt(from);
        let before = "";
        let after = "";
        for (const block of blocks) {
            if (from === block.from) after = "\n\n";
            else if (from === block.to) before = "\n\n";
            else if (from === block.to + 1 && line.length === 0) before = "\n";
        }
        if (!before && !after) return made;
        const changes = [
            ...(before ? [{ from, insert: before }] : []),
            ...(after ? [{ from: from + insert.length, insert: after }] : []),
        ];
        return [made, { changes, sequential: true }];
    }
}
