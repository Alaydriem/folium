import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { get, writable, type Readable, type Writable } from "svelte/store";
import type { BranchMissing, WaitingRepo } from "../bindings";
import type { CloneManager } from "./CloneManager";
import type { Api } from "./services/Api";
import type { ApiEvents } from "./services/ApiEvents";

/** The repos of a backup that are not on this device yet, and the screen that shows them. */
export class WaitingManager {
    private readonly listStore: Writable<WaitingRepo[]> = writable([]);
    public readonly list: Readable<WaitingRepo[]> = { subscribe: this.listStore.subscribe };

    // The rows of the screen, which also holds the repos that were downloaded while it shows.
    // Null while the screen is closed.
    private readonly screenStore: Writable<WaitingRepo[] | null> = writable(null);
    public readonly screen: Readable<WaitingRepo[] | null> = {
        subscribe: this.screenStore.subscribe,
    };

    // By repo id, the downloads of this session that took another branch.
    private readonly missingStore: Writable<Record<string, BranchMissing>> = writable({});
    public readonly missing: Readable<Record<string, BranchMissing>> = {
        subscribe: this.missingStore.subscribe,
    };

    // The person left the screen, which then does not come back by itself.
    private left = false;

    constructor(
        private readonly api: Api,
        private readonly events: ApiEvents,
        private readonly clones: CloneManager,
        private readonly say: (message: string) => void,
    ) {}

    listen(): Promise<UnlistenFn> {
        return this.events.onBranchMissing((missing) =>
            this.missingStore.update((all) => ({ ...all, [missing.repo_id]: missing })),
        );
    }

    /** The list as it is now. The one before stays when it cannot be read. */
    async read(): Promise<WaitingRepo[]> {
        try {
            return await this.api.listWaitingRepos();
        } catch (error) {
            await warn("the waiting repos were not read", { error: String(error) });
            return get(this.listStore);
        }
    }

    /** Takes what was read, beside the ids of the repos that are on this device. */
    show(waiting: WaitingRepo[], repos: string[]): void {
        this.listStore.set(waiting);
        const rows = get(this.screenStore);
        if (!rows) {
            // With a repo on the device the screen never opens.
            if (!this.left && !repos.length && waiting.length) this.screenStore.set(waiting);
            return;
        }
        const kept = rows.filter(
            (row) =>
                waiting.some((entry) => entry.id === row.id) ||
                repos.includes(row.id) ||
                this.downloads(row.id),
        );
        const added = waiting.filter((entry) => !rows.some((row) => row.id === entry.id));
        const next = [...kept, ...added];
        this.screenStore.set(next.length ? next : null);
    }

    open(): void {
        this.left = false;
        const waiting = get(this.listStore);
        if (waiting.length) this.screenStore.set(waiting);
    }

    leave(): void {
        this.left = true;
        this.screenStore.set(null);
    }

    /** The token goes to the call only. */
    download(repo: WaitingRepo, token: string): void {
        this.dropJob(repo.id);
        // The backup decides whether the repo syncs.
        const typed = { url: repo.address, root: "", sync: true };
        const look = { name: repo.name, color: repo.color, dye: repo.dye, icon: repo.icon };
        this.clones.start({ ...typed, ...look, waiting: repo.id }, token);
    }

    async remove(id: string): Promise<void> {
        try {
            await this.api.removeWaitingRepo(id);
            this.dropJob(id);
        } catch (error) {
            this.say(String(error));
        }
    }

    private downloads(id: string): boolean {
        return get(this.clones.jobs).some((job) => job.waiting === id && !job.failure);
    }

    private dropJob(id: string): void {
        const job = get(this.clones.jobs).find((entry) => entry.waiting === id);
        if (job) this.clones.drop(job.id);
    }
}
