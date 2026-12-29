import type { TreeLine } from "../../../components/shell/TreeLine";

/** A row of a tree: an entry, or the row that stands for the files a big folder does not show. */
export type FolderRow = { line: TreeLine } | { more: number; folder: string; depth: number };
