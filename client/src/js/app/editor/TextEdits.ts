import type { ChangeSet } from "@codemirror/state";
import type { TextEdit } from "../../bindings";

/** The edits that a save sends: offsets are UTF-16 units of the text before all of them. */
export class TextEdits {
    static from(changes: ChangeSet): TextEdit[] {
        const edits: TextEdit[] = [];
        changes.iterChanges((from, to, _fromB, _toB, inserted) => {
            edits.push({ from, to, insert: inserted.toString() });
        });
        return edits;
    }
}
