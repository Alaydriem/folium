import type { SetupOutcome } from "../bindings/SetupOutcome";
import type { SetupPhase } from "../bindings/SetupPhase";

/** A setup of sync that runs, or how it ended. It holds no token. */
export interface SetupJob {
    address: string;
    phase: SetupPhase;
    done: number;
    total: number;
    canceling: boolean;
    // Null while the setup runs.
    outcome: SetupOutcome | null;
}
