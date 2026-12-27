import type { ClonePhase } from "../../js/bindings/ClonePhase";

/** The words of one step of a clone: before it, in it and after it. */
export interface CloneStepWords {
    phase: ClonePhase;
    later: string;
    now: string;
    done: string;
}
