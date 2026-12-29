import { describe, expect, it } from "vitest";
import { SyncLook } from "../../../components/look/parts/SyncLook";
import type { SyncState } from "../../../js/bindings/SyncState";

const NOW = 10 * 86_400_000;

describe("SyncLook", () => {
    it.each<[SyncState, string]>([
        [{ kind: "Off" }, "Sync is off"],
        [{ kind: "Idle", at_ms: NOW - 120_000, local: false }, "Synced 2 min ago"],
        [{ kind: "Idle", at_ms: NOW - 86_400_000, local: false }, "Synced 1 day ago"],
        [{ kind: "Idle", at_ms: null, local: false }, "Not synced yet"],
        [{ kind: "Idle", at_ms: null, local: true }, "Only on this device"],
        [{ kind: "Idle", at_ms: NOW, local: true }, "Only on this device"],
        [{ kind: "Running" }, "Syncing"],
        [
            { kind: "NeedsYou", deletions: null, conflicts: [], author_missing: true },
            "Add your name to sync",
        ],
        [{ kind: "Offline", at_ms: null, unsent: 0 }, "Offline"],
        [{ kind: "Offline", at_ms: null, unsent: 1 }, "Offline, 1 change not sent"],
        [{ kind: "Offline", at_ms: null, unsent: 3 }, "Offline, 3 changes not sent"],
        [{ kind: "Paused", reason: "Another branch is active" }, "Another branch is active"],
        [{ kind: "Failed", message: "no route", needs_token: false }, "Sync failed"],
    ])("reads %o as %s", (state, label) => {
        expect(new SyncLook(state, NOW).label).toBe(label);
    });
});
