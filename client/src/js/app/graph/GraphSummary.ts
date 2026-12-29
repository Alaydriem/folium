import type { FolderRow } from "./FolderRow";

export interface GraphSummary {
    notes: number;
    links: number;
    unlinked: number;
    unlinkedShown: boolean;
    folders: FolderRow[];
    // `label` is what shows, where `folder` also names the notebook.
    leftOut: { folder: string; label?: string; count: number }[];
}
