import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { get, writable, type Readable, type Writable } from "svelte/store";
import { RelativeAge } from "../../../components/look/parts/RelativeAge";
import { VersionWords } from "../../../components/versions/VersionWords";
import type { NoteChange, VersionText } from "../../bindings";
import type { ToastAction } from "../overlay/Toast";
import { OutsideFile } from "../outside/OutsideFile";
import type { Api } from "../services/Api";
import type { ApiEvents } from "../services/ApiEvents";

/**
 * The change that another program made to the note of one screen: whether there is one, the page
 * that shows it, and the two ways to end it.
 */
export class NoteChangeManager {
    // The managers of one window, so that a change that ends on one screen ends on the others.
    private static readonly ofApi = new WeakMap<Api, Set<NoteChangeManager>>();

    private static readonly RECENT = 7 * 86_400_000;

    private readonly changeStore: Writable<NoteChange | null> = writable(null);
    private readonly showingStore: Writable<boolean> = writable(false);
    private readonly textStore: Writable<VersionText | null> = writable(null);
    private readonly failedStore: Writable<boolean> = writable(false);
    private readonly busyStore: Writable<boolean> = writable(false);

    public readonly change: Readable<NoteChange | null> = { subscribe: this.changeStore.subscribe };
    // The page of the change lies over the note.
    public readonly showing: Readable<boolean> = { subscribe: this.showingStore.subscribe };
    public readonly text: Readable<VersionText | null> = { subscribe: this.textStore.subscribe };
    public readonly failed: Readable<boolean> = { subscribe: this.failedStore.subscribe };
    public readonly busy: Readable<boolean> = { subscribe: this.busyStore.subscribe };

    private unlisten: UnlistenFn[] = [];
    private gone = false;
    // The note is on the screen, so it was read when it leaves it.
    private visible = false;
    // Count the questions, so that a late answer for an earlier one is dropped.
    private markAsked = 0;
    private textAsked = 0;

    // `flush` saves the open notes of the repo, and rejects when it cannot. `elsewhere` says
    // whether another screen of the window shows the note.
    constructor(
        private readonly api: Api,
        private readonly events: ApiEvents,
        private readonly repoId: string,
        private readonly path: string,
        private readonly flush: () => Promise<void>,
        private readonly say: (message: string, action?: ToastAction) => void,
        private readonly elsewhere: () => boolean,
    ) {}

    /** The second line of the page of a change. */
    static line(atMs: number, nowMs: number): string {
        let when = VersionWords.when(atMs, nowMs);
        if (/^(Today|Yesterday)/.test(when)) when = when[0].toLowerCase() + when.slice(1);
        else if (nowMs - atMs < NoteChangeManager.RECENT) when = RelativeAge.ago(atMs, nowMs);
        return `By another program, ${when}`;
    }

    async start(): Promise<void> {
        let all = NoteChangeManager.ofApi.get(this.api);
        if (!all) NoteChangeManager.ofApi.set(this.api, (all = new Set()));
        all.add(this);
        // A file in no notebook has no mark.
        if (OutsideFile.is(this.repoId)) return;
        const stops = [
            await this.events.onNoteMarked(({ repo_id, paths }) => {
                if (this.visible && repo_id === this.repoId && paths.includes(this.path)) {
                    void this.ask();
                }
            }),
            // Too early to ask for a new mark, but a clock that is there can be out of date.
            await this.events.onRepoChanged(({ repo_id, paths }) => {
                if (repo_id !== this.repoId || !paths.includes(this.path)) return;
                if (get(this.changeStore) && !get(this.busyStore)) void this.ask();
            }),
        ];
        if (this.gone) stops.forEach((stop) => stop());
        else this.unlisten = stops;
    }

    cleanup(): void {
        this.gone = true;
        this.markAsked += 1;
        this.textAsked += 1;
        NoteChangeManager.ofApi.get(this.api)?.delete(this);
        this.unlisten.forEach((stop) => stop());
        this.unlisten = [];
    }

    /** The note is on the screen. */
    arrive(): void {
        if (this.visible || OutsideFile.is(this.repoId)) return;
        this.visible = true;
        void this.ask();
    }

    /** The note is no longer on this screen. Typed words are saved before it counts as read. */
    async left(): Promise<void> {
        // A screen that was left already must not end a change that came afterwards.
        if (!this.visible) return;
        this.visible = false;
        this.clear();
        try {
            await this.flush();
        } catch {
            // The note shows that it was not saved.
            return;
        }
        if (!this.elsewhere()) await this.read();
    }

    show(): void {
        if (!get(this.changeStore) || get(this.showingStore)) return;
        this.showingStore.set(true);
        void this.load();
    }

    retry(): void {
        void this.load();
    }

    /** "Done", or the Back of a phone. */
    async done(): Promise<void> {
        if (!get(this.showingStore) || get(this.busyStore)) return;
        this.clear();
        try {
            await this.flush();
        } catch {
            // The note was not read, so its clock stays.
            await this.ask();
            return;
        }
        await this.read();
    }

    // Only a press of the person may call this.
    async bringBack(): Promise<void> {
        if (!get(this.showingStore) || get(this.busyStore)) return;
        this.busyStore.set(true);
        try {
            // Text that was typed a moment ago belongs in the copy that goes to the trash.
            if (!(await this.saved("Could not save the note, so nothing was brought back."))) {
                return;
            }
            const { trash_id, version } = await this.api.bringBackReadText(this.repoId, this.path);
            this.clear();
            const undo =
                trash_id === null
                    ? undefined
                    : { label: "Undo", run: () => void this.undo(version, trash_id) };
            this.say("The old text is back.", undo);
            this.askOthers();
        } catch {
            this.say("Could not bring the old text back.");
            await this.warnOf("the old text of a note was not brought back");
        } finally {
            this.busyStore.set(false);
        }
    }

    // Runs from the message, which stays when the screen is gone.
    private async undo(version: string, trashId: string): Promise<void> {
        // Typed text must be on the disk, or the note would seem to hold the old text still.
        if (!(await this.saved("Could not save the note, so nothing was undone."))) return;
        try {
            const undone = await this.api.undoReadText(this.repoId, this.path, version, trashId);
            if (!undone) this.say("The note changed since, so it stays as it is.");
        } catch {
            this.say("Could not undo.");
            await this.warnOf("a brought back text was not undone");
        }
    }

    private async ask(): Promise<void> {
        const asked = ++this.markAsked;
        try {
            const change = await this.api.noteOpened(this.repoId, this.path);
            if (asked !== this.markAsked) return;
            if (!change) return this.clear();
            this.changeStore.set(change);
            if (get(this.showingStore)) await this.load();
        } catch {
            if (asked !== this.markAsked) return;
            await this.warnOf("the change of a note was not asked for");
        }
    }

    private async load(): Promise<void> {
        const asked = ++this.textAsked;
        this.failedStore.set(false);
        try {
            const text = await this.api.noteChangeText(this.repoId, this.path);
            if (asked !== this.textAsked) return;
            // The same text again is not drawn again, so the page does not move.
            if (JSON.stringify(text) !== JSON.stringify(get(this.textStore))) {
                this.textStore.set(text);
            }
        } catch {
            if (asked !== this.textAsked) return;
            this.textStore.set(null);
            this.failedStore.set(true);
            await this.warnOf("the change of a note was not read");
        }
    }

    // No change, and no answer that is still on its way brings one.
    private clear(): void {
        this.markAsked += 1;
        this.textAsked += 1;
        this.showingStore.set(false);
        this.changeStore.set(null);
        this.textStore.set(null);
        this.failedStore.set(false);
    }

    private async read(): Promise<void> {
        try {
            await this.api.noteRead(this.repoId, this.path);
        } catch {
            await this.warnOf("a note was not marked as read");
            return;
        }
        this.askOthers();
    }

    // Another screen of the same note still shows the change that ended here.
    private askOthers(): void {
        for (const other of NoteChangeManager.ofApi.get(this.api) ?? []) {
            if (other.visible && other.is(this.repoId, this.path) && get(other.changeStore)) {
                void other.ask();
            }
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

    private is(repoId: string, path: string): boolean {
        return repoId === this.repoId && path === this.path;
    }

    // The error can name a path, so only the repo is logged.
    private async warnOf(message: string): Promise<void> {
        await warn(message, { repo_id: this.repoId });
    }
}
