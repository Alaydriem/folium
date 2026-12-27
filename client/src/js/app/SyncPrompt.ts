import type { SyncState } from "../bindings";
import type { TabManager } from "./TabManager";

/** Opens the Sync tab when a repo asks about deletions, one time for each question. */
export class SyncPrompt {
    private readonly asked = new Map<string, string>();

    constructor(private readonly tabs: TabManager) {}

    async see(repoId: string, state: SyncState): Promise<void> {
        const question = state.kind === "NeedsYou" ? state.deletions : null;
        if (!question) {
            // Any other state can hide a question that is still open.
            if (["Idle", "Off", "NeedsYou"].includes(state.kind)) this.asked.delete(repoId);
            return;
        }
        const key = JSON.stringify(question);
        if (this.asked.get(repoId) === key) return;
        this.asked.set(repoId, key);
        // A tab that opens would take the keys. The status line says it instead.
        if (!this.typing()) await this.tabs.reveal({ kind: "sync", repoId });
    }

    private typing(): boolean {
        const focused = document.activeElement;
        if (!(focused instanceof HTMLElement)) return false;
        return focused.matches("input, textarea, [contenteditable]:not([contenteditable=false])");
    }
}
