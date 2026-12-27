import type { TreeEntry } from "../../js/bindings";

// One line of the sidebar of the library: all artifacts, a folder or a file.
export interface LibraryRow {
    label: string;
    depth: number;
    // The files in a folder. 0 for a file.
    count: number;
    entry: TreeEntry;
}
