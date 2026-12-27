import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { get, writable, type Readable, type Writable } from "svelte/store";
import type {
    ConflictAnswer,
    DeletionAnswer,
    HiddenGroup,
    HistoryEntry,
    SyncState,
    TrashItem,
} from "../bindings";
import type { Api } from "./services/Api";
import type { ApiEvents } from "./services/ApiEvents";

/** The sync state of one repo, what the person answers to it, and its past versions. */
export class SyncManager {
    private readonly stateStore: Writable<SyncState | null> = writable(null);
    private readonly waitingStore: Writable<Extract<SyncState, { kind: "NeedsYou" }> | null> =
        writable(null);
    private readonly hiddenStore: Writable<HiddenGroup[]> = writable([]);
    private readonly historyStore: Writable<HistoryEntry[]> = writable([]);
    private readonly trashStore: Writable<TrashItem[]> = writable([]);
    private readonly busyStore: Writable<boolean> = writable(false);
    private readonly failureStore: Writable<string> = writable("");
    private readonly loadedStore: Writable<boolean> = writable(false);

    public readonly state: Readable<SyncState | null> = { subscribe: this.stateStore.subscribe };
    // What the person is asked. A sync that runs does not take the question off the screen.
    public readonly waiting: Readable<Extract<SyncState, { kind: "NeedsYou" }> | null> = {
        subscribe: this.waitingStore.subscribe,
    };
    public readonly hidden: Readable<HiddenGroup[]> = { subscribe: this.hiddenStore.subscribe };
    public readonly history: Readable<HistoryEntry[]> = { subscribe: this.historyStore.subscribe };
    public readonly trash: Readable<TrashItem[]> = { subscribe: this.trashStore.subscribe };
    public readonly busy: Readable<boolean> = { subscribe: this.busyStore.subscribe };
    public readonly failure: Readable<string> = { subscribe: this.failureStore.subscribe };
    // True once the history and the trash were read.
    public readonly loaded: Readable<boolean> = { subscribe: this.loadedStore.subscribe };

    private unlisten: UnlistenFn | null = null;
    private gone = false;
    private wantsHidden = false;

    // `flush` saves the open notes of the repo, and rejects when it cannot.
    constructor(
        private readonly api: Api,
        private readonly events: ApiEvents,
        private readonly repoId: string,
        private readonly flush: () => Promise<void>,
    ) {}

    async start(): Promise<void> {
        const stop = await this.events.onSyncState(({ repo_id, state }) => {
            if (repo_id !== this.repoId) return;
            const before = get(this.stateStore)?.kind;
            this.show(state);
            // A sync can change which notes git sees.
            if (this.wantsHidden && before === "Running" && state.kind !== "Running") {
                void this.loadHidden();
            }
        });
        if (this.gone) return stop();
        this.unlisten = stop;
        try {
            this.show(await this.api.getSyncState(this.repoId));
        } catch (error) {
            await this.failed("Could not read the sync state.", error);
        }
    }

    cleanup(): void {
        this.gone = true;
        this.unlisten?.();
        this.unlisten = null;
    }

    async loadHidden(): Promise<void> {
        this.wantsHidden = true;
        try {
            this.hiddenStore.set(await this.api.listHidden(this.repoId));
        } catch (error) {
            await this.failed("Could not look for hidden notes.", error);
        }
    }

    // Only a click of the person may call this.
    answerDeletions(answer: DeletionAnswer): Promise<boolean> {
        return this.act("Could not send the answer.", async () => {
            this.show(await this.api.answerDeletions(this.repoId, answer));
        });
    }

    answerConflict(path: string, answer: ConflictAnswer): Promise<boolean> {
        return this.act("Could not settle the note.", async () => {
            this.show(await this.api.answerConflict(this.repoId, path, answer));
        });
    }

    // An empty folder is the top of the repo.
    keepHidden(folder: string): Promise<boolean> {
        return this.act("Could not keep the files.", async () => {
            await this.api.keepHidden(this.repoId, folder || null);
            await this.loadHidden();
        });
    }

    syncNow(): Promise<boolean> {
        return this.act("Could not sync.", async () => {
            this.show(await this.api.syncNow(this.repoId));
        });
    }

    saveAuthor(name: string, email: string): Promise<boolean> {
        return this.act("Could not save the name.", async () => {
            const settings = await this.api.getAppSettings();
            await this.api.setAppSettings({
                ...settings,
                author_name: name,
                author_email: email,
            });
            this.show(await this.api.syncNow(this.repoId));
        });
    }

    saveToken(token: string): Promise<boolean> {
        return this.act("Could not save the token.", async () => {
            await this.api.setRepoToken(this.repoId, token);
            this.show(await this.api.syncNow(this.repoId));
        });
    }

    async loadHistory(): Promise<void> {
        try {
            const [trash, history] = await Promise.all([
                this.api.listTrash(this.repoId),
                this.api.syncHistory(this.repoId),
            ]);
            this.trashStore.set(trash);
            this.historyStore.set(history);
        } catch (error) {
            await this.failed("Could not read the history.", error);
        }
        this.loadedStore.set(true);
    }

    // Gives the path that the file has now.
    async restoreTrash(id: string): Promise<string | null> {
        let path: string | null = null;
        await this.act("Could not bring the file back.", async () => {
            path = await this.api.restoreTrash(this.repoId, id);
            await this.loadHistory();
        });
        return path;
    }

    // The old text is written as a new change of the file, which the next sync sends.
    restoreVersion(entryId: string, path: string): Promise<boolean> {
        return this.act("Could not restore that version.", async () => {
            await this.api.restoreVersion(this.repoId, entryId, path);
            await this.loadHistory();
        });
    }

    private show(state: SyncState): void {
        this.stateStore.set(state);
        if (state.kind === "NeedsYou") this.waitingStore.set(state);
        else if (state.kind !== "Running") this.waitingStore.set(null);
    }

    // One action at a time, so that two quick clicks do not answer twice.
    private async act(message: string, work: () => Promise<void>): Promise<boolean> {
        if (get(this.busyStore)) return false;
        this.busyStore.set(true);
        this.failureStore.set("");
        try {
            await this.flush();
            await work();
            return true;
        } catch (error) {
            await this.failed(message, error);
            return false;
        } finally {
            this.busyStore.set(false);
        }
    }

    private async failed(message: string, error: unknown): Promise<void> {
        this.failureStore.set(message);
        await warn("an action of the sync tab failed", {
            repo_id: this.repoId,
            error: String(error),
        });
    }
}
