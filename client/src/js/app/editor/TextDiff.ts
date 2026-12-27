import { ChangeSet } from "@codemirror/state";

/** One change that turns a text into another: it keeps the common start and end. */
export class TextDiff {
    static changes(before: string, after: string): ChangeSet {
        const limit = Math.min(before.length, after.length);
        let start = 0;
        while (start < limit && before.charCodeAt(start) === after.charCodeAt(start)) start += 1;
        let end = 0;
        while (
            end < limit - start &&
            before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)
        ) {
            end += 1;
        }
        const to = before.length - end;
        const insert = after.slice(start, after.length - end);
        const change = start === to && insert === "" ? [] : { from: start, to, insert };
        return ChangeSet.of(change, before.length);
    }
}
