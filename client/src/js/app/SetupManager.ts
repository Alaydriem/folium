import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get, writable, type Readable, type Writable } from "svelte/store";
import { SetupText } from "../../components/sync/SetupText";
import type { SetupOutcome, SetupProgress, SyncState } from "../bindings";
import type { SetupJob } from "./SetupJob";
import type { Api } from "./services/Api";

/** The setups of sync, which go on also when their page is closed. */
export class SetupManager {
    private readonly jobsStore: Writable<Record<string, SetupJob>> = writable({});
    public readonly jobs: Readable<Record<string, SetupJob>> = {
        subscribe: this.jobsStore.subscribe,
    };

    constructor(
        private readonly api: Api,
        private readonly reload: () => Promise<void>,
    ) {}

    // The token, and a login in the address, go to Rust and into nothing that is kept here.
    async start(repoId: string, address: string, token: string): Promise<void> {
        const before = get(this.jobsStore)[repoId];
        if (before && !before.outcome) return;
        this.put(repoId, {
            address: SetupText.kept(address),
            phase: "Reaching",
            done: 0,
            total: 0,
            canceling: false,
            outcome: null,
        });
        let outcome: SetupOutcome;
        try {
            outcome = await this.api.connectSync({
                repo_id: repoId,
                address,
                token: token || null,
            });
        } catch (error) {
            outcome = { kind: "Failed", failure: { kind: "Other", message: String(error) } };
        }
        // Before the outcome shows, so that the pages read the new address.
        if (outcome.kind === "Done" || outcome.kind === "SendsLater") await this.reload();
        this.change(repoId, { outcome });
    }

    async cancel(repoId: string): Promise<void> {
        this.change(repoId, { canceling: true });
        try {
            await this.api.cancelConnect(repoId);
        } catch {
            this.change(repoId, { canceling: false });
            await warn("a setup was not canceled", { repo_id: repoId });
        }
    }

    see({ repo_id, phase, done, total }: SetupProgress): void {
        const job = get(this.jobsStore)[repo_id];
        if (job && !job.outcome) this.change(repo_id, { phase, done, total });
    }

    // What the page said about a setup is old news once the notebook syncs again.
    seeSync(repoId: string, state: SyncState): void {
        const kind = get(this.jobsStore)[repoId]?.outcome?.kind;
        const done = kind === "Done" && state.kind !== "Idle";
        const sent =
            kind === "SendsLater" && state.kind === "Idle" && !state.local && state.at_ms !== null;
        if (done || sent) this.drop(repoId);
    }

    /** Forgets the notebooks that are not listed any more. */
    keep(repoIds: string[]): void {
        Object.keys(get(this.jobsStore))
            .filter((id) => !repoIds.includes(id))
            .forEach((id) => this.drop(id));
    }

    private drop(repoId: string): void {
        this.jobsStore.update(({ [repoId]: _, ...others }) => others);
    }

    private put(repoId: string, job: SetupJob): void {
        this.jobsStore.update((all) => ({ ...all, [repoId]: job }));
    }

    private change(repoId: string, next: Partial<SetupJob>): void {
        this.jobsStore.update((all) =>
            all[repoId] ? { ...all, [repoId]: { ...all[repoId], ...next } } : all,
        );
    }
}
