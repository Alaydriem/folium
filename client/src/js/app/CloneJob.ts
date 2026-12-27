import type { CloneProgress } from "../bindings";
import type { CloneTyped } from "./CloneTyped";

/** A clone that runs, or one that failed while no form showed it. */
export interface CloneJob extends CloneTyped {
    id: string;
    progress: CloneProgress | null;
    canceling: boolean;
    // Empty while the clone runs.
    failure: string;
}
