import { get, writable, type Readable, type Writable } from "svelte/store";
import type { AddRepo, CloneProgress, Repo } from "../bindings";
import type { CloneJob } from "./CloneJob";
import type { CloneOutcome } from "./CloneOutcome";
import type { CloneTyped } from "./CloneTyped";
import type { Api } from "./services/Api";

/** The clones that go on also when their form is closed. */
export class CloneManager {
    private readonly jobsStore: Writable<CloneJob[]> = writable([]);
    public readonly jobs: Readable<CloneJob[]> = { subscribe: this.jobsStore.subscribe };

    private readonly ends = new Map<string, Promise<CloneOutcome>>();
    private readonly watchers = new Map<string, number>();

    constructor(
        private readonly api: Api,
        private readonly add: (request: AddRepo) => Promise<Repo>,
    ) {}

    /** Gives the id of the clone. */
    start(typed: CloneTyped, token: string): string {
        const id = crypto.randomUUID();
        const job = { ...typed, id, progress: null, canceling: false, failure: "" };
        this.jobsStore.update((all) => [...all, job]);
        this.ends.set(id, this.run(id, typed, token));
        return id;
    }

    find(id: string): CloneJob | undefined {
        return get(this.jobsStore).find((job) => job.id === id);
    }

    result(id: string): Promise<CloneOutcome> {
        return this.ends.get(id) ?? Promise.resolve({ repo: null, failure: "", watched: false });
    }

    /** A form shows this clone until the returned function is called. */
    watch(id: string): () => void {
        this.watchers.set(id, (this.watchers.get(id) ?? 0) + 1);
        return () => void this.watchers.set(id, (this.watchers.get(id) ?? 1) - 1);
    }

    async cancel(id: string): Promise<void> {
        this.change(id, { canceling: true });
        await this.api.cancelClone(id);
    }

    see(progress: CloneProgress): void {
        this.change(progress.clone_id, { progress });
    }

    drop(id: string): void {
        this.jobsStore.update((all) => all.filter((job) => job.id !== id));
        this.ends.delete(id);
        this.watchers.delete(id);
    }

    private async run(id: string, typed: CloneTyped, token: string): Promise<CloneOutcome> {
        try {
            const repo = await this.add({
                kind: "Clone",
                url: typed.url,
                root: typed.root || null,
                token: token || null,
                clone_id: id,
                sync: typed.sync,
                ...(typed.waiting ? { waiting: typed.waiting } : {}),
            });
            const watched = this.watched(id);
            this.drop(id);
            return { repo, failure: "", watched };
        } catch (error) {
            const watched = this.watched(id);
            const failure = this.find(id)?.canceling ? "" : String(error);
            // With no form, the row keeps the message until the person looks. The row of a repo
            // from a backup keeps it also after a form showed the clone.
            if ((watched && !typed.waiting) || !failure) this.drop(id);
            else this.change(id, { failure });
            return { repo: null, failure, watched };
        }
    }

    private watched(id: string): boolean {
        return (this.watchers.get(id) ?? 0) > 0;
    }

    private change(id: string, next: Partial<CloneJob>): void {
        this.jobsStore.update((all) =>
            all.map((job) => (job.id === id ? { ...job, ...next } : job)),
        );
    }
}
