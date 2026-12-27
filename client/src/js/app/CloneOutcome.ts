import type { Repo } from "../bindings";

/** How a clone ended. A canceled one has no repo and no failure. */
export interface CloneOutcome {
    repo: Repo | null;
    failure: string;
    // A form showed the clone when it ended.
    watched: boolean;
}
