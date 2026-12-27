import type { TreeEntry } from "../../js/bindings/TreeEntry";

export interface RepoTree {
    entries: TreeEntry[];
    paths: Set<string>;
    // The folder of the repo could not be read.
    failed: boolean;
}
