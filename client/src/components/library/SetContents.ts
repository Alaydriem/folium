import type { ArtifactItem } from "../../js/bindings";
import type { SetGroup } from "./SetGroup";

// What the page of a set shows, from top to bottom.
export interface SetContents {
    top: ArtifactItem[];
    groups: SetGroup[];
}
