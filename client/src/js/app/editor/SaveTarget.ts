import type { ChangeSet, Text } from "@codemirror/state";

/** The text that a save queue saves, the one way the queue changes it, and what it tells. */
export interface SaveTarget {
    text(): Text;
    // Changes that came from the disk. They are not edits of the person.
    apply(changes: ChangeSet): void;
    // False when a save failed, true when one worked.
    saved?(ok: boolean): void;
    // True while the text holds edits that are not on disk.
    waiting?(waiting: boolean): void;
    // The file was gone, and the edits brought it back.
    restored?(): void;
    // A merge put the other text in a second file, at this path.
    keptBeside?(path: string): void;
}
