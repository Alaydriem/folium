import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { get, writable, type Readable, type Writable } from "svelte/store";
import { HistoryText } from "../../components/sync/HistoryText";
import { VersionWords } from "../../components/versions/VersionWords";
import type { HistoryChange, HistoryEntry, VersionPlace } from "../bindings";
import type { ToastAction } from "./overlay/Toast";
import type { Api } from "./services/Api";
import type { ApiEvents } from "./services/ApiEvents";

/** What one sync did to one file, and the way to bring back the version from before it. */
export class HistoryChangeManager {
    private readonly changeStore: Writable<HistoryChange | null> = writable(null);
    private readonly syncStore: Writable<HistoryEntry | null> = writable(null);
    private readonly failedStore: Writable<boolean> = writable(false);
    private readonly busyStore: Writable<boolean> = writable(false);

    // Its parts keep their identity while they stay the same, so that what shows them does not
    // load again.
    public readonly change: Readable<HistoryChange | null> = {
        subscribe: this.changeStore.subscribe,
    };
    // Null while it is not known, and for a sync that is no longer in the list.
    public readonly sync: Readable<HistoryEntry | null> = { subscribe: this.syncStore.subscribe };
    public readonly failed: Readable<boolean> = { subscribe: this.failedStore.subscribe };
    public readonly busy: Readable<boolean> = { subscribe: this.busyStore.subscribe };

    private unlisten: UnlistenFn | null = null;
    private gone = false;
    private visible = false;
    // Counts the questions, so that a late answer for an earlier one is dropped.
    private asked = 0;
    // The syncs of the notebook, which also name the time of the version from before.
    private syncs: HistoryEntry[] = [];

    // `flush` saves the open notes of the repo, and rejects when it cannot.
    constructor(
        private readonly api: Api,
        private readonly events: ApiEvents,
        private readonly repoId: string,
        private readonly path: string,
        private readonly entryId: string,
        private readonly flush: () => Promise<void>,
        private readonly say: (message: string, action?: ToastAction) => void,
    ) {}

    async start(): Promise<void> {
        const stop = await this.events.onRepoChanged(({ repo_id, paths }) => {
            if (this.visible && repo_id === this.repoId && paths.includes(this.path)) {
                void this.load();
            }
        });
        if (this.gone) stop();
        else this.unlisten = stop;
    }

    cleanup(): void {
        this.gone = true;
        this.visible = false;
        this.asked += 1;
        this.unlisten?.();
        this.unlisten = null;
    }

    // Nothing is asked for while the screen is hidden.
    show(visible: boolean): void {
        this.visible = visible;
        if (visible) void this.load();
    }

    async load(): Promise<void> {
        const asked = ++this.asked;
        this.failedStore.set(false);
        try {
            const [change, syncs] = await Promise.all([
                this.api.historyChange(this.repoId, this.entryId, this.path),
                this.listed(),
            ]);
            if (asked !== this.asked) return;
            this.syncs = syncs;
            this.syncStore.set(syncs.find((entry) => entry.id === this.entryId) ?? null);
            this.changeStore.set(this.merged(change));
        } catch {
            if (asked !== this.asked) return;
            this.failedStore.set(true);
            await this.warnOf("a change of a sync was not read");
        }
    }

    // Only a press of the person may call this.
    async bringBack(): Promise<void> {
        const before = get(this.changeStore)?.before;
        if (!before || get(this.busyStore)) return;
        this.busyStore.set(true);
        try {
            // Text that was typed a moment ago belongs in the copy that goes to the trash.
            if (!(await this.saved("Could not save the note, so nothing was brought back."))) {
                return;
            }
            const { trash_id } = await this.api.bringBackVersion(
                this.repoId,
                this.path,
                before.id,
                before.path,
            );
            const undo =
                trash_id === null
                    ? undefined
                    : { label: "Undo", run: () => void this.undo(before, trash_id) };
            this.say(this.broughtBack(before), undo);
            if (this.visible) void this.load();
        } catch {
            this.say("Could not bring this version back.");
            await this.warnOf("a version from before a sync was not brought back");
        } finally {
            this.busyStore.set(false);
        }
    }

    // Runs from the message, which stays when the page is gone.
    private async undo(before: VersionPlace, trashId: string): Promise<void> {
        // Typed text must be on the disk, or the file would seem to hold the version still.
        if (!(await this.saved("Could not save the note, so nothing was undone."))) return;
        try {
            const undone = await this.api.undoBringBack(
                this.repoId,
                this.path,
                before.id,
                before.path,
                trashId,
            );
            const what = HistoryText.kind(this.path) === "note" ? "note" : "page";
            if (!undone) this.say(`The ${what} changed since, so it stays as it is.`);
        } catch {
            this.say("Could not undo.");
            await this.warnOf("a brought back version was not undone");
        }
    }

    // The version from before a sync is the one of the sync before it.
    private broughtBack(before: VersionPlace): string {
        const then = this.syncs.find((entry) => entry.id === before.id);
        return then ? VersionWords.back(then.at_ms, Date.now()) : "The old version is back.";
    }

    // Without the list the change still shows, with no name for its sync.
    private async listed(): Promise<HistoryEntry[]> {
        if (this.syncs.some((entry) => entry.id === this.entryId)) return this.syncs;
        try {
            return await this.api.syncHistory(this.repoId);
        } catch {
            await this.warnOf("the syncs of a notebook were not read");
            return [];
        }
    }

    private merged(next: HistoryChange): HistoryChange {
        const now = get(this.changeStore);
        if (!now) return next;
        const same = <T>(old: T, value: T) =>
            JSON.stringify(old) === JSON.stringify(value) ? old : value;
        return same(now, {
            before: same(now.before, next.before),
            after: same(now.after, next.after),
            text: same(now.text, next.text),
            present: next.present,
        });
    }

    private async saved(failure: string): Promise<boolean> {
        try {
            await this.flush();
            return true;
        } catch {
            this.say(failure);
            return false;
        }
    }

    // The error can name a path, so only the repo is logged.
    private async warnOf(message: string): Promise<void> {
        await warn(message, { repo_id: this.repoId });
    }
}
