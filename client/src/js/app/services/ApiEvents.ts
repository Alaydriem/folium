import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
    CloneProgress,
    LookChanged,
    RepoChanged,
    SyncStateChanged,
    SyncTroubleChanged,
} from "../../bindings";

/** The events that Rust sends to the page. */
export class ApiEvents {
    onRepoChanged(handler: (changed: RepoChanged) => void): Promise<UnlistenFn> {
        return listen<RepoChanged>("repo-changed", (event) => handler(event.payload));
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

    onCloneProgress(handler: (progress: CloneProgress) => void): Promise<UnlistenFn> {
        return listen<CloneProgress>("clone-progress", (event) => handler(event.payload));
    }

    /** The person tapped a notice while Folium runs. */
    onOpenSync(handler: () => void): Promise<UnlistenFn> {
        return listen("open-sync", () => handler());
    }
}
