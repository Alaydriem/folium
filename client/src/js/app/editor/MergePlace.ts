import { ChangeSet, Text } from "@codemirror/state";
import { LineDiff, type LineChange } from "./LineDiff";
import { TextDiff } from "./TextDiff";

/** A merged text, put around what was typed while the merge ran. */
export interface Merged {
    // What changes in the text on the screen.
    shown: ChangeSet;
    // The typed edits, against the merged text.
    pending: ChangeSet;
}

export class MergePlace {
    /**
     * `typed` are the edits of `mine`, the text that was sent. One change is made for each group of
     * lines that the merge changed, so that typed text keeps its place. `null` when a typed line is
     * one of those that the merge changed: the merged text then has no place for it.
     */
    static of(mine: Text, merged: string, typed: ChangeSet): Merged | null {
        const after = merged.split("\n");
        const changes = LineDiff.changes(mine.toString().split("\n"), after);
        if (MergePlace.#meets(mine, changes, typed)) return null;

        const all: { from: number; to: number; insert: string }[] = [];
        // Lines that come above the first one. They go before what is typed at the start.
        let top = "";
        for (const change of changes) {
            const lines = after.slice(change.start, change.end);
            if (change.to === 0) top = `${lines.join("\n")}\n`;
            else all.push(MergePlace.#change(mine, change, lines));
        }
        const rest = ChangeSet.of(all, mine.length);
        let shown = rest.map(typed);
        let pending = typed.map(rest, true);
        if (top) {
            const first = ChangeSet.of({ from: 0, insert: top }, rest.newLength);
            shown = shown.compose(first.map(pending, true));
            pending = pending.map(first);
        }
        return { shown, pending };
    }

    // True when a typed edit is on a line that the merge changed, or goes across a place where the
    // merge put lines.
    static #meets(mine: Text, changes: LineChange[], typed: ChangeSet): boolean {
        let meets = false;
        typed.iterChangedRanges((from, to) => {
            const first = mine.lineAt(from).number - 1;
            const last = mine.lineAt(to).number - 1;
            meets ||= changes.some((change) =>
                change.from === change.to
                    ? first < change.from && change.from <= last
                    : first < change.to && last >= change.from,
            );
        });
        return meets;
    }

    // The place in the text of one group of lines.
    static #change(mine: Text, { from, to }: LineChange, lines: string[]) {
        // New lines go behind the line above them, so that text typed there stays with it.
        if (from === to) {
            const at = mine.line(from).to;
            return { from: at, to: at, insert: `\n${lines.join("\n")}` };
        }
        const start = mine.line(from + 1).from;
        if (lines.length === 0) {
            // The last lines go with the line end before them.
            return to < mine.lines
                ? { from: start, to: mine.line(to + 1).from, insert: "" }
                : { from: Math.max(0, start - 1), to: mine.length, insert: "" };
        }
        const end = mine.line(to).to;
        const old = mine.sliceString(start, end);
        const text = lines.join("\n");
        // Inside the group, only what differs changes, so that a caret stays with its words.
        let found = { from: start, to: start, insert: "" };
        TextDiff.changes(old, text).iterChanges((low, high, _a, _b, insert) => {
            found = { from: start + low, to: start + high, insert: insert.toString() };
        });
        return found;
    }
}
