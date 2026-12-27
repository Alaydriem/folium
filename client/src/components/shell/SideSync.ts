import type { SyncState } from "../../js/bindings/SyncState";
import type { SyncLineState } from "../look/rows/SyncLineState";

// Which sync line a state of a repo shows.
export class SideSync {
    static of(state: SyncState): SyncLineState {
        switch (state.kind) {
            case "Off":
                return "off";
            case "Idle":
                return "done";
            case "Running":
                return "busy";
            case "Offline":
                return "offline";
            default:
                return "question";
        }
    }
}
