import type { TreeLine } from "../../../components/shell/TreeLine";

/**
 * A row of a tree: an entry, the row that stands for the files a big folder does not show, the row
 * under a folder with files that Folium cannot open, or the row for the hidden folders in it.
 */
export type FolderRow =
    | { line: TreeLine }
    | { more: number; folder: string; depth: number }
    | { others: number; folder: string; depth: number; shown: boolean }
    | { hidden: string[]; folder: string; depth: number; shown: boolean };
