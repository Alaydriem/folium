import type { TreeEntry } from "../../js/bindings/TreeEntry";

export interface TreeLine {
    entry: TreeEntry;
    depth: number;
    open: boolean;
    // The place among the entries of the same folder, from 1, and their count.
    position: number;
    size: number;
}
