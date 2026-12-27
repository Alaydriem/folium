import type { UnlistenFn } from "@tauri-apps/api/event";
import type {
    CloneProgress,
    LookChanged,
    RepoChanged,
    SyncStateChanged,
    SyncTroubleChanged,
} from "../js/bindings";
import type { ApiEvents } from "../js/app/services/ApiEvents";

/** `ApiEvents` with no Rust: a test or the fake api sends the events. */
export class FakeApiEvents implements ApiEvents {
    private readonly repoHandlers = new Set<(changed: RepoChanged) => void>();
    private readonly listHandlers = new Set<() => void>();
    private readonly lookHandlers = new Set<(changed: LookChanged) => void>();
    private readonly syncHandlers = new Set<(changed: SyncStateChanged) => void>();
    private readonly troubleHandlers = new Set<(changed: SyncTroubleChanged) => void>();
    private readonly cloneHandlers = new Set<(progress: CloneProgress) => void>();
    private readonly openHandlers = new Set<() => void>();

    async onRepoChanged(handler: (changed: RepoChanged) => void): Promise<UnlistenFn> {
        this.repoHandlers.add(handler);
        return () => void this.repoHandlers.delete(handler);
    }

    async onReposChanged(handler: () => void): Promise<UnlistenFn> {
        this.listHandlers.add(handler);
        return () => void this.listHandlers.delete(handler);
    }

    async onLookChanged(handler: (changed: LookChanged) => void): Promise<UnlistenFn> {
        this.lookHandlers.add(handler);
        return () => void this.lookHandlers.delete(handler);
    }

    async onSyncState(handler: (changed: SyncStateChanged) => void): Promise<UnlistenFn> {
        this.syncHandlers.add(handler);
        return () => void this.syncHandlers.delete(handler);
    }

    async onSyncTrouble(handler: (changed: SyncTroubleChanged) => void): Promise<UnlistenFn> {
        this.troubleHandlers.add(handler);
        return () => void this.troubleHandlers.delete(handler);
    }

    async onOpenSync(handler: () => void): Promise<UnlistenFn> {
        this.openHandlers.add(handler);
        return () => void this.openHandlers.delete(handler);
    }

    async onCloneProgress(handler: (progress: CloneProgress) => void): Promise<UnlistenFn> {
        this.cloneHandlers.add(handler);
        return () => void this.cloneHandlers.delete(handler);
    }

    emitCloneProgress(progress: CloneProgress): void {
        this.cloneHandlers.forEach((handler) => handler(progress));
    }

    emitOpenSync(): void {
        this.openHandlers.forEach((handler) => handler());
    }

    emitRepoChanged(changed: RepoChanged): void {
        this.repoHandlers.forEach((handler) => handler(changed));
    }

    emitReposChanged(): void {
        this.listHandlers.forEach((handler) => handler());
    }

    emitLookChanged(changed: LookChanged): void {
        this.lookHandlers.forEach((handler) => handler(changed));
    }

    emitSyncTrouble(changed: SyncTroubleChanged): void {
        this.troubleHandlers.forEach((handler) => handler(changed));
    }

    emitSyncState(changed: SyncStateChanged): void {
        this.syncHandlers.forEach((handler) => handler(changed));
    }
}
