import type { SyncState } from "../../../js/bindings/SyncState";
import { RelativeAge } from "./RelativeAge";
import { UnsentText } from "./UnsentText";

export class SyncLook {
    readonly tone: "ok" | "busy" | "warn" | "quiet";
    readonly label: string;

    constructor(state: SyncState, nowMs: number) {
        switch (state.kind) {
            case "Off":
                [this.tone, this.label] = ["quiet", "Sync is off"];
                break;
            case "Idle":
                [this.tone, this.label] = [
                    "ok",
                    state.at_ms === null
                        ? "Not synced yet"
                        : `Synced ${RelativeAge.ago(state.at_ms, nowMs)}`,
                ];
                break;
            case "Running":
                [this.tone, this.label] = ["busy", "Syncing"];
                break;
            case "Offline":
                [this.tone, this.label] = [
                    "quiet",
                    state.unsent === 0 ? "Offline" : `Offline, ${UnsentText.of(state.unsent)}`,
                ];
                break;
            case "Paused":
                [this.tone, this.label] = ["warn", state.reason];
                break;
            case "NeedsYou":
                [this.tone, this.label] = ["warn", "Sync needs you"];
                break;
            case "Failed":
                [this.tone, this.label] = ["warn", "Sync failed"];
                break;
        }
    }
}
