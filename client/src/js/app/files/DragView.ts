import type { TreeEntry } from "../../bindings";

/** The row that is dragged, and what the pointer is over. */
export interface DragView {
    repoId: string;
    entry: TreeEntry;
    // The folder that a drop moves into: null for the top, undefined where a drop does nothing.
    to: string | null | undefined;
    x: number;
    y: number;
    // A finger hides what is under it, so the label stands elsewhere.
    pointer: "mouse" | "touch";
    // Set where the pointer is on the row of the notebook, or on the bar at the bottom.
    over?: "notebook" | "bar";
}
