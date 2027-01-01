import { listen, type UnlistenFn } from "@tauri-apps/api/event";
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
} from "../../bindings";

/** The events that Rust sends to the page. */
export class ApiEvents {
    onRepoChanged(handler: (changed: RepoChanged) => void): Promise<UnlistenFn> {
        return listen<RepoChanged>("repo-changed", (event) => handler(event.payload));
    }

    /** Another program changed a note since it was last read. */
    onNoteMarked(handler: (marked: NoteMarked) => void): Promise<UnlistenFn> {
        return listen<NoteMarked>("note-marked", (event) => handler(event.payload));
    }

    /** A repo was added, removed or changed. */
    onReposChanged(handler: () => void): Promise<UnlistenFn> {
        return listen("repos-changed", () => handler());
    }

    /** Icons, colors, pins or covers changed, here or by a sync. */
    onLookChanged(handler: (changed: LookChanged) => void): Promise<UnlistenFn> {
        return listen<LookChanged>("look-changed", (event) => handler(event.payload));
    }

    onSyncState(handler: (changed: SyncStateChanged) => void): Promise<UnlistenFn> {
        return listen<SyncStateChanged>("sync-state", (event) => handler(event.payload));
    }

    /** A repo needs the person before it syncs again, or no longer does. */
    onSyncTrouble(handler: (changed: SyncTroubleChanged) => void): Promise<UnlistenFn> {
        return listen<SyncTroubleChanged>("sync-trouble", (event) => handler(event.payload));
    }

    /** A download took another branch, because the one of the backup is gone. */
    onBranchMissing(handler: (missing: BranchMissing) => void): Promise<UnlistenFn> {
        return listen<BranchMissing>("branch-missing", (event) => handler(event.payload));
    }

    /** Quit was chosen. The page saves and then ends Folium. */
    onQuitRequested(handler: (number: number) => void): Promise<UnlistenFn> {
        return listen<number>("quit-requested", (event) => handler(event.payload));
    }

    /** The computer is about to end the session. */
    onSaveRequested(handler: (round: number) => void): Promise<UnlistenFn> {
        return listen<number>("save-requested", (event) => handler(event.payload));
    }

    /** Another program file was started while this one runs. The name is that of the file. */
    onAnotherStarted(handler: (name: string) => void): Promise<UnlistenFn> {
        return listen<string>("another-folium", (event) => handler(event.payload));
    }

    onCloneProgress(handler: (progress: CloneProgress) => void): Promise<UnlistenFn> {
        return listen<CloneProgress>("clone-progress", (event) => handler(event.payload));
    }

    /** How far the setup of sync is. */
    onSyncSetup(handler: (progress: SetupProgress) => void): Promise<UnlistenFn> {
        return listen<SetupProgress>("sync-setup", (event) => handler(event.payload));
    }

    /** A picture of a page was made before a card asked for it. */
    onPreviewTaken(handler: (taken: PreviewTaken) => void): Promise<UnlistenFn> {
        return listen<PreviewTaken>("preview-taken", (event) => handler(event.payload));
    }

    /** The person tapped a notice while Folium runs. */
    onOpenSync(handler: () => void): Promise<UnlistenFn> {
        return listen("open-sync", () => handler());
    }

    /** A file of the system waits for the page. */
    onOpenFile(handler: () => void): Promise<UnlistenFn> {
        return listen("open-file", () => handler());
    }

    /** Another program changed a watched file that is in no notebook. */
    onOutsideChanged(handler: (changed: RepoChanged) => void): Promise<UnlistenFn> {
        return listen<RepoChanged>("outside-changed", (event) => handler(event.payload));
    }

    /** A link from another app waits for the page. */
    onOpenLink(handler: () => void): Promise<UnlistenFn> {
        return listen("open-link", () => handler());
    }
}
