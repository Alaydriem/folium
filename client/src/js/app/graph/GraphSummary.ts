import type { FolderRow } from "./FolderRow";

export interface GraphSummary {
    notes: number;
    links: number;
    unlinked: number;
    unlinkedShown: boolean;
    folders: FolderRow[];
    leftOut: { folder: string; count: number }[];
}
