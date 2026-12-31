import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { TargetKinds } from "../../../components/shell/TargetKinds";
import type { OpenedFile } from "../../bindings";
import type { OverlayStore } from "../overlay/OverlayStore";
import type { Toast } from "../overlay/Toast";
import type { Api } from "../services/Api";
import type { ApiEvents } from "../services/ApiEvents";
import type { TabManager } from "../TabManager";

/** The files that the system hands over. Each one gets a tab. */
export class FileArrival {
    private heard: UnlistenFn | null = null;
    private stopped = false;
    // One take at a time, so that the files open in the order in which they came.
    private queue: Promise<void> = Promise.resolve();

    constructor(
        private readonly api: Api,
        private readonly events: ApiEvents,
        private readonly tabs: TabManager,
        private readonly overlays: OverlayStore,
        private readonly toast: Toast,
    ) {}

    /** Call when the list of notebooks was read and the kept tabs are back. */
    async start(): Promise<void> {
        const heard = await this.events.onOpenFile(() => void this.take());
        if (this.stopped) return heard();
        this.heard = heard;
        // The files can also have started Folium.
        await this.take();
    }

    stop(): void {
        this.stopped = true;
        this.heard?.();
        this.heard = null;
    }

    private take(): Promise<void> {
        this.queue = this.queue.then(async () => {
            try {
                for (const file of await this.api.takeOpenFiles()) await this.open(file);
            } catch {
                this.toast.tell("Could not open the file.");
                // The error can hold a name or a path, so it is not logged.
                await warn("a file of the system did not open");
            }
        });
        return this.queue;
    }

    private async open(file: OpenedFile): Promise<void> {
        if (file.kind === "Gone") {
            return this.toast.tell(`${file.name} is not there any more.`);
        }
        if (file.kind === "Failed") {
            return this.toast.tell(`Could not open ${file.name}.`);
        }
        const { repo_id, path, kind } = file.place;
        const screen = TargetKinds.of(kind);
        if (!screen) return;
        // What lies over the page would hide the file.
        this.overlays.giveWay();
        await this.tabs.open({ kind: screen, repoId: repo_id, path }, { newTab: true });
    }
}
