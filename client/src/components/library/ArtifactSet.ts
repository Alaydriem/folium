import type { ArtifactItem } from "../../js/bindings";

// A marked folder that the library shows as one artifact.
export interface ArtifactSet {
    path: string;
    name: string;
    // The date of the newest file.
    modified_ms: number;
    files: ArtifactItem[];
}
