import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { get, writable, type Readable, type Writable } from "svelte/store";
import { VersionWords } from "../../components/versions/VersionWords";
import type { NoteVersions, VersionText } from "../bindings";
import type { ToastAction } from "./overlay/Toast";
import type { Api } from "./services/Api";
import type { ApiEvents } from "./services/ApiEvents";
import type { VersionRow } from "./VersionRow";

/** The versions of one note, the one that is chosen, and the way to bring one back. */
export class VersionsManager {
    static readonly PAGE = 100;

    // The key of the row for the text that no version holds.
    private static readonly UNKEPT = "now";

    private readonly rowsStore: Writable<VersionRow[]> = writable([]);
    private readonly moreStore: Writable<boolean> = writable(false);
    private readonly cutStore: Writable<boolean> = writable(false);
    private readonly loadedStore: Writable<boolean> = writable(false);
    private readonly failedStore: Writable<boolean> = writable(false);
    private readonly chosenStore: Writable<string | null> = writable(null);
    private readonly textStore: Writable<VersionText | null> = writable(null);
    private readonly textFailedStore: Writable<boolean> = writable(false);
    private readonly busyStore: Writable<boolean> = writable(false);
    private readonly deviceStore: Writable<string> = writable("");
    private readonly onlyHereStore: Writable<boolean> = writable(false);

    public readonly rows: Readable<VersionRow[]> = { subscribe: this.rowsStore.subscribe };
    // There are older versions than the list holds.
    public readonly more: Readable<boolean> = { subscribe: this.moreStore.subscribe };
    // The older versions are not on this device.
    public readonly cut: Readable<boolean> = { subscribe: this.cutStore.subscribe };
    public readonly loaded: Readable<boolean> = { subscribe: this.loadedStore.subscribe };
    public readonly failed: Readable<boolean> = { subscribe: this.failedStore.subscribe };
    public readonly chosen: Readable<string | null> = { subscribe: this.chosenStore.subscribe };
    public readonly text: Readable<VersionText | null> = { subscribe: this.textStore.subscribe };
    public readonly textFailed: Readable<boolean> = {
        subscribe: this.textFailedStore.subscribe,
    };
    public readonly busy: Readable<boolean> = { subscribe: this.busyStore.subscribe };
    // The name that this device writes into its versions.
    public readonly device: Readable<string> = { subscribe: this.deviceStore.subscribe };
    // The notebook has no address. Only read while the list is empty.
    public readonly onlyHere: Readable<boolean> = { subscribe: this.onlyHereStore.subscribe };

    private unlisten: UnlistenFn[] = [];
    private gone = false;
    private limit = VersionsManager.PAGE;
    // Count the questions, so that a late answer for an earlier one is dropped.
    private listAsked = 0;
    private textAsked = 0;
    // A version that still waits was asked for. Once for each page.
    private hurried = false;

    // `flush` saves the open notes of the repo, and rejects when it cannot. `open` shows the note.
    constructor(
        private readonly api: Api,
        private readonly events: ApiEvents,
        private readonly repoId: string,
        private readonly path: string,
        private readonly flush: () => Promise<void>,
        private readonly say: (message: string, action?: ToastAction) => void,
        private readonly open: () => Promise<void>,
    ) {}

    async start(): Promise<void> {
        const stops = [
            await this.events.onRepoChanged(({ repo_id, paths }) => {
                if (repo_id === this.repoId && paths.includes(this.path)) void this.load();
            }),
            await this.events.onSyncState(({ repo_id, state }) => {
                if (repo_id === this.repoId && state.kind !== "Running") void this.load();
            }),
        ];
        if (this.gone) stops.forEach((stop) => stop());
        else this.unlisten = stops;
    }

    cleanup(): void {
        this.gone = true;
        this.listAsked += 1;
        this.textAsked += 1;
        this.unlisten.forEach((stop) => stop());
        this.unlisten = [];
    }

    async load(): Promise<void> {
        const asked = ++this.listAsked;
        // A save that fails was reported by the editor, and the versions can still be read.
        await this.flush().catch(() => {});
        if (asked !== this.listAsked) return;
        try {
            const [list, settings] = await Promise.all([
                this.api.noteVersions(this.repoId, this.path, this.limit),
                this.api.getAppSettings(),
            ]);
            const onlyHere =
                list.versions.length === 0 && (await this.api.repoAddress(this.repoId)) === null;
            if (asked !== this.listAsked) return;
            const rows = this.rowsOf(list, settings.device_name);
            const chosen = this.followed(get(this.rowsStore), rows);
            this.deviceStore.set(settings.device_name);
            this.onlyHereStore.set(onlyHere);
            this.moreStore.set(list.more);
            this.cutStore.set(list.cut);
            this.rowsStore.set(rows);
            // Set here, so that the text on the page stays until the new one is read.
            if (chosen) this.chosenStore.set(chosen);
            this.failedStore.set(false);
            this.loadedStore.set(true);
            // The text on disk can have changed, so the chosen one is read again.
            if (get(this.chosenStore)) await this.choose(chosen);
            if (list.versions.length === 0 && !settings.sync_paused) await this.hurry();
        } catch {
            if (asked !== this.listAsked) return;
            this.failedStore.set(true);
            this.loadedStore.set(true);
            await this.warnOf("the versions of a note were not read");
        }
    }

    showMore(): Promise<void> {
        this.limit += VersionsManager.PAGE;
        return this.load();
    }

    async choose(key: string | null): Promise<void> {
        const asked = ++this.textAsked;
        if (key !== get(this.chosenStore)) this.textStore.set(null);
        this.textFailedStore.set(false);
        this.chosenStore.set(key);
        const row = get(this.rowsStore).find((one) => one.key === key);
        if (!row) return;
        try {
            const text = await this.api.noteVersion(
                this.repoId,
                row.id ? row.path : this.path,
                row.id,
                row.since,
            );
            if (asked !== this.textAsked) return;
            // The same text again is not drawn again, so the page does not move.
            if (JSON.stringify(text) !== JSON.stringify(get(this.textStore))) {
                this.textStore.set(text);
            }
        } catch {
            if (asked !== this.textAsked) return;
            this.textFailedStore.set(true);
            await this.warnOf("a version of a note was not read");
        }
    }

    // Only a press of the person may call this.
    async bringBack(key: string): Promise<void> {
        const row = get(this.rowsStore).find((one) => one.key === key);
        const id = row?.id;
        if (!row || !id || row.now || get(this.busyStore)) return;
        this.busyStore.set(true);
        try {
            // Text that was typed a moment ago belongs in the copy that goes to the trash.
            if (!(await this.saved("Could not save the note, so nothing was brought back."))) {
                return;
            }
            const { trash_id } = await this.api.bringBackVersion(
                this.repoId,
                this.path,
                id,
                row.path,
            );
            await this.open();
            const undo =
                trash_id === null
                    ? undefined
                    : { label: "Undo", run: () => void this.undo(id, row.path, trash_id) };
            this.say(VersionWords.back(row.atMs, Date.now()), undo);
        } catch {
            this.say("Could not bring this version back.");
            await this.warnOf("a version was not brought back");
        } finally {
            this.busyStore.set(false);
        }
    }

    // Runs from the message, which stays when the page is gone.
    private async undo(id: string, versionPath: string, trashId: string): Promise<void> {
        // Typed text must be on the disk, or the note would seem to hold the version still.
        if (!(await this.saved("Could not save the note, so nothing was undone."))) return;
        try {
            const undone = await this.api.undoBringBack(
                this.repoId,
                this.path,
                id,
                versionPath,
                trashId,
            );
            if (!undone) this.say("The note changed since, so it stays as it is.");
        } catch {
            this.say("Could not undo.");
            await this.warnOf("a brought back version was not undone");
        }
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

    // A note that was renamed or moved a moment ago has no version under its name until the
    // change that waits gets one. The sync that makes it has the list read again.
    private async hurry(): Promise<void> {
        if (this.hurried) return;
        try {
            const repos = await this.api.listRepos();
            const kept = repos.find((repo) => repo.id === this.repoId)?.settings.sync_on;
            if (!kept || this.hurried || this.gone) return;
            this.hurried = true;
            await this.api.noteLeft(this.repoId);
        } catch {
            await this.warnOf("a waiting version of a note was not asked for");
        }
    }

    // The key that the chosen row has in the new list. A writing session that got a newer version
    // has a new key, but its oldest version stays.
    private followed(before: VersionRow[], rows: VersionRow[]): string | null {
        const chosen = get(this.chosenStore);
        if (!chosen || rows.some((row) => row.key === chosen)) return chosen;
        // Text that got a version is in the newest one.
        if (chosen === VersionsManager.UNKEPT) return rows[0]?.key ?? null;
        const old = before.find((row) => row.key === chosen);
        if (!old) return null;
        const start = (row: VersionRow) => row.since?.id ?? row.id;
        return rows.find((row) => start(row) === start(old))?.key ?? null;
    }

    private rowsOf({ versions, unkept }: NoteVersions, ownDevice: string): VersionRow[] {
        const rows = versions.map((version, at) => ({
            key: version.id,
            id: version.id,
            path: version.path,
            atMs: version.at_ms,
            device: version.device,
            lines: version.lines,
            first: version.first,
            since: version.since,
            now: !unkept && at === 0,
        }));
        if (!unkept) return rows;
        const first = {
            key: VersionsManager.UNKEPT,
            id: null,
            path: this.path,
            atMs: unkept.at_ms,
            device: ownDevice,
            lines: unkept.lines,
            first: false,
            since: null,
            now: true,
        };
        return [first, ...rows];
    }

    // The error can name a path, so only the repo is logged.
    private async warnOf(message: string): Promise<void> {
        await warn(message, { repo_id: this.repoId });
    }
}
