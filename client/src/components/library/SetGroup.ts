import type { ArtifactItem } from "../../js/bindings";

// The files of one subfolder of a set.
export interface SetGroup {
    path: string;
    // The path below the set, as the heading shows it.
    label: string;
    files: ArtifactItem[];
}
