import type { TreeLine } from "../../../components/shell/TreeLine";

/**
 * A row of a tree: an entry, the row that stands for the files a big folder does not show, or the
 * row under a folder with files that Folium cannot open.
 */
export type FolderRow =
    | { line: TreeLine }
    | { more: number; folder: string; depth: number }
    | { others: number; folder: string; depth: number; shown: boolean };
