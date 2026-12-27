import { describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { info } from "@charlesportwoodii/tauri-plugin-curia";
import { invokeCalls, mockInvoke } from "./tauri";

/**
 * Proves the IPC mocks are in effect. `vi.mock` registers nothing unless something imports
 * the module that calls it, and every other test would still pass without the mocks.
 */
describe("Tauri IPC mock", () => {
    it("routes a registered command to its handler", async () => {
        mockInvoke({ probe_repo: () => ({ host: "notes" }) });
        await expect(invoke("probe_repo", { repo: "notes" })).resolves.toEqual({
            host: "notes",
        });
    });

    it("records what the app asked for", async () => {
        mockInvoke({ probe_repo: () => ({}) });
        await invoke("probe_repo", { repo: "notes" });
        expect(invokeCalls()).toEqual([{ cmd: "probe_repo", args: { repo: "notes" } }]);
    });

    // A screen that starts calling something new should fail loudly here rather than
    // silently reading undefined.
    it("rejects a command nobody registered", async () => {
        mockInvoke({});
        await expect(invoke("some_new_command")).rejects.toThrow(/unmocked invoke/);
    });

    it("silences the logger rather than letting it reach a missing backend", () => {
        expect(() => info("nothing should throw here")).not.toThrow();
        expect(vi.isMockFunction(info)).toBe(true);
    });
});
