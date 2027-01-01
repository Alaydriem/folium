import type { UnlistenFn } from "@tauri-apps/api/event";
import type {
    BranchMissing,
    CloneProgress,
    LookChanged,
    NoteMarked,
    PreviewTaken,
    RepoChanged,
    SetupProgress,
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
    private readonly linkHandlers = new Set<() => void>();
    private readonly previewHandlers = new Set<(taken: PreviewTaken) => void>();

    private readonly quitHandlers = new Set<(number: number) => void>();
    private readonly saveHandlers = new Set<(round: number) => void>();
    private readonly startHandlers = new Set<(name: string) => void>();

    async onRepoChanged(handler: (changed: RepoChanged) => void): Promise<UnlistenFn> {
        this.repoHandlers.add(handler);
        return () => void this.repoHandlers.delete(handler);
    }

    private readonly markHandlers = new Set<(marked: NoteMarked) => void>();

    async onNoteMarked(handler: (marked: NoteMarked) => void): Promise<UnlistenFn> {
        this.markHandlers.add(handler);
        return () => void this.markHandlers.delete(handler);
    }

    emitNoteMarked(marked: NoteMarked): void {
        this.markHandlers.forEach((handler) => handler(marked));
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

    async onPreviewTaken(handler: (taken: PreviewTaken) => void): Promise<UnlistenFn> {
        this.previewHandlers.add(handler);
        return () => void this.previewHandlers.delete(handler);
    }

    async onOpenSync(handler: () => void): Promise<UnlistenFn> {
        this.openHandlers.add(handler);
        return () => void this.openHandlers.delete(handler);
    }

    private readonly fileHandlers = new Set<() => void>();
    private readonly outsideHandlers = new Set<(changed: RepoChanged) => void>();

    async onOpenFile(handler: () => void): Promise<UnlistenFn> {
        this.fileHandlers.add(handler);
        return () => void this.fileHandlers.delete(handler);
    }

    emitOpenFile(): void {
        this.fileHandlers.forEach((handler) => handler());
    }

    async onOutsideChanged(handler: (changed: RepoChanged) => void): Promise<UnlistenFn> {
        this.outsideHandlers.add(handler);
        return () => void this.outsideHandlers.delete(handler);
    }

    emitOutsideChanged(changed: RepoChanged): void {
        this.outsideHandlers.forEach((handler) => handler(changed));
    }

    async onOpenLink(handler: () => void): Promise<UnlistenFn> {
        this.linkHandlers.add(handler);
        return () => void this.linkHandlers.delete(handler);
    }

    emitOpenLink(): void {
        this.linkHandlers.forEach((handler) => handler());
    }

    private readonly branchHandlers = new Set<(missing: BranchMissing) => void>();

    async onBranchMissing(handler: (missing: BranchMissing) => void): Promise<UnlistenFn> {
        this.branchHandlers.add(handler);
        return () => void this.branchHandlers.delete(handler);
    }

    emitBranchMissing(missing: BranchMissing): void {
        this.branchHandlers.forEach((handler) => handler(missing));
    }

    async onQuitRequested(handler: (number: number) => void): Promise<UnlistenFn> {
        this.quitHandlers.add(handler);
        return () => void this.quitHandlers.delete(handler);
    }

    async onSaveRequested(handler: (round: number) => void): Promise<UnlistenFn> {
        this.saveHandlers.add(handler);
        return () => void this.saveHandlers.delete(handler);
    }

    async onAnotherStarted(handler: (name: string) => void): Promise<UnlistenFn> {
        this.startHandlers.add(handler);
        return () => void this.startHandlers.delete(handler);
    }

    emitQuitRequested(number: number): void {
        this.quitHandlers.forEach((handler) => handler(number));
    }

    emitSaveRequested(round: number): void {
        this.saveHandlers.forEach((handler) => handler(round));
    }

    emitAnotherStarted(name: string): void {
        this.startHandlers.forEach((handler) => handler(name));
    }

    async onCloneProgress(handler: (progress: CloneProgress) => void): Promise<UnlistenFn> {
        this.cloneHandlers.add(handler);
        return () => void this.cloneHandlers.delete(handler);
    }

    emitCloneProgress(progress: CloneProgress): void {
        this.cloneHandlers.forEach((handler) => handler(progress));
    }

    private readonly setupHandlers = new Set<(progress: SetupProgress) => void>();

    async onSyncSetup(handler: (progress: SetupProgress) => void): Promise<UnlistenFn> {
        this.setupHandlers.add(handler);
        return () => void this.setupHandlers.delete(handler);
    }

    emitSyncSetup(progress: SetupProgress): void {
        this.setupHandlers.forEach((handler) => handler(progress));
    }

    emitPreviewTaken(taken: PreviewTaken): void {
        this.previewHandlers.forEach((handler) => handler(taken));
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
