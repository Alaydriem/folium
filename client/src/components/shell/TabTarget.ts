import type { TabKind } from "./TabKind";

// What a tab shows. A screen of no one repo, such as the list of repos, has an empty `repoId`.
export interface TabTarget {
    kind: TabKind;
    repoId: string;
    path?: string;
    // The set that a file was opened from, whose files it steps through.
    set?: string;
}
