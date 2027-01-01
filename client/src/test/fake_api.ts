import type {
    AddRepo,
    AppSettings,
    ArtifactAccess,
    ArtifactItem,
    Attachment,
    BroughtBack,
    ChangeSource,
    ConflictAnswer,
    ConnectSync,
    DeletionAnswer,
    Document,
    EntryKind,
    FolderCheck,
    FolderLookChange,
    GitIdentity,
    GraphData,
    GraphEdge,
    GraphLayout,
    GraphLayoutChange,
    HiddenGroup,
    HistoryChange,
    HistoryEntry,
    Link,
    LinkAnswer,
    LookData,
    MergeOutcome,
    MergeRequest,
    NoteChange,
    NoteDates,
    NoteLinks,
    OpenWithOutcome,
    NoteVersions,
    NotebookPlace,
    OldTextBack,
    OpenedFile,
    OutsideInfo,
    PageFault,
    VersionPlace,
    VersionText,
    RelayStatus,
    RenamePreview,
    Repo,
    RepoSettings,
    ResolvedLink,
    SaveOutcome,
    SaveRequest,
    SearchField,
    FolderHit,
    SearchHit,
    SearchKind,
    SearchRequest,
    SearchResponse,
    SyncState,
    SetupOutcome,
    SyncTrouble,
    TrashItem,
    TreeEntry,
    WaitingRepo,
} from "../js/bindings";
import type { Api } from "../js/app/services/Api";
import { TextEndings } from "../js/app/files/TextEndings";
import { FakeApiEvents } from "./fake_api_events";
import type { FakeFile } from "./fake_file";
import { FakeLinks } from "./fake_links";
import { FakeNotes } from "./fake_notes";
import type { FakeRepo } from "./fake_repo";

/** `Api` with no Rust. It holds everything in memory and starts with one repo of sample notes. */
export class FakeApi implements Api {
    static readonly REPO_ID = "sample";

    private readonly repos = new Map<string, FakeRepo>();
    private readonly storage = new Map<string, string>();
    noticesAsked = 0;
    // The places of files that are in no notebook, by id. No list of notebooks holds them.
    private readonly outsidePlaces = new Map<string, { top: string; place: FakeRepo }>();
    // The files of the system that wait for the page.
    private openedFiles: OpenedFile[] = [];
    // The version that a removed file had, so that no later file has it again.
    private readonly removed = new Map<string, number>();
    // Each watch of an outside file that was asked for.
    readonly watchCalls: [string, string, boolean][] = [];
    // The answer to the link that waits for the page, and how often the page asked for it.
    openLink: LinkAnswer | null = null;
    linkTakes = 0;
    private tapped: string | null = null;
    private readonly troubles = new Map<string, SyncTrouble>();
    private settings: AppSettings = {
        device_name: "This computer",
        show_marks: false,
        external_content: false,
        keep_running: true,
        crash_reports: true,
        usage_data: null,
        start_with_system: false,
        sync_paused: false,
        relay_address: null,
        ideas_repo: null,
        trusted_folders: [],
        author_name: null,
        author_email: null,
    };
    // Whether there is an icon by the clock, what was asked of the window, and whether the page
    // said that it takes Quit.
    trayIcon = false;
    /** What `noteVersion` answers. A test sets its own. */
    noteVersionText: VersionText = {
        parts: [
            { change: "Same", text: "Water the mint " },
            { change: "Removed", text: "daily" },
            { change: "Added", text: "at dusk" },
            { change: "Same", text: ".\n" },
        ],
    };
    /** What `noteVersions` answers, for each note. A test sets its own. */
    noteVersionList: NoteVersions = {
        versions: [
            {
                id: "7c41d0e",
                path: "Garden/Herbs.md",
                at_ms: 1_700_086_400_000,
                device: "Phone",
                lines: 4,
                first: false,
                since: null,
            },
            {
                id: "1f0c2a9",
                path: "Garden/Herbs.md",
                at_ms: 1_700_000_000_000,
                device: "PC",
                lines: 6,
                first: true,
                since: null,
            },
        ],
        more: false,
        cut: false,
        unkept: null,
    };
    /** The text that `bringBackVersion` writes, for each version. A test sets its own. */
    broughtText = "Water the mint daily.\n";
    windowCalls: string[] = [];
    pageListens = false;
    quitsTaken: number[] = [];
    // What the sync server would say, and whether it can be told that this device leaves.
    relayStatus: RelayStatus = { state: { kind: "Off" }, repos_left_out: 0 };
    relayReached = true;
    // The key that a join keeps. No call gives it back.
    relayKey: string | null = null;
    private clock = Date.UTC(2026, 0, 15, 9, 0);

    constructor(readonly events: FakeApiEvents = new FakeApiEvents()) {
        const sample = this.emptyRepo(FakeApi.REPO_ID, "Sample notes", "C:/samples/notes");
        for (const [path, text] of FakeNotes.files()) {
            sample.files.set(path, this.file(text));
        }
        this.repos.set(FakeApi.REPO_ID, sample);
    }

    async joinRelay(address: string, code: string): Promise<void> {
        if (code !== "GOOD-CODE-0001") {
            throw "This code does not work. It may be used already, or too old.";
        }
        this.settings.relay_address = address;
        this.relayKey = "made-up-key";
        this.relayStatus = { state: { kind: "Connected" }, repos_left_out: 0 };
    }

    async leaveRelay(): Promise<boolean> {
        this.settings.relay_address = null;
        this.relayKey = null;
        this.relayStatus = { state: { kind: "Off" }, repos_left_out: 0 };
        return this.relayReached;
    }

    async relayState(): Promise<RelayStatus> {
        return this.relayStatus;
    }

    async relayDeviceCode(): Promise<string> {
        return "NEXT-CODE-0002";
    }

    async chooseMarkdownApp(): Promise<void> {}

    async windowStays(): Promise<boolean> {
        return this.settings.keep_running && this.trayIcon;
    }

    async hideWindow(): Promise<void> {
        this.windowCalls.push("hide");
    }

    async showWindow(): Promise<void> {
        this.windowCalls.push("show");
    }

    async quitApp(): Promise<void> {
        this.windowCalls.push("quit");
    }

    async quitTaken(number: number): Promise<void> {
        this.quitsTaken.push(number);
    }

    async savedForEnd(round: number): Promise<void> {
        this.windowCalls.push(`saved ${round}`);
    }

    async restartApp(): Promise<void> {
        this.windowCalls.push("restart");
    }

    readonly pageFaults: PageFault[] = [];

    async reportPageFault(fault: PageFault): Promise<void> {
        this.pageFaults.push(fault);
    }

    private installations = 1;

    async installationId(): Promise<string> {
        return `installation-${this.installations}`;
    }

    async renewInstallationId(): Promise<string> {
        this.installations += 1;
        return this.installationId();
    }

    async listensForQuit(): Promise<void> {
        this.pageListens = true;
    }

    /** A top folder that is no notebook, with its files. */
    addOutside(id: string, top: string, files: Record<string, string>): void {
        const place = this.emptyRepo(id, top, `C:/samples/${top}`);
        for (const [path, text] of Object.entries(files)) place.files.set(path, this.file(text));
        this.outsidePlaces.set(id, { top, place });
    }

    /** As the system hands files to Folium. */
    arrive(...files: OpenedFile[]): void {
        this.openedFiles.push(...files);
        this.events.emitOpenFile();
    }

    /** Stands for another program that takes the file away. */
    removeOnDisk(repoId: string, path: string): void {
        const files = this.repo(repoId).files;
        this.removed.set(`${repoId}\n${path}`, files.get(path)?.version ?? 0);
        files.delete(path);
        this.tellChange(repoId, path, "Outside");
    }

    async takeOpenFiles(): Promise<OpenedFile[]> {
        return this.openedFiles.splice(0);
    }

    async watchOutside(repoId: string, path: string, on: boolean): Promise<void> {
        this.watchCalls.push([repoId, path, on]);
    }

    async outsideFile(repoId: string, path: string): Promise<OutsideInfo> {
        if (!repoId.startsWith("outside:")) throw "only a file outside a notebook";
        const found = this.outsidePlaces.get(repoId);
        const none = { shown: "", full: "" };
        if (!found) return { ...none, gone: false, unknown: true };
        if (!found.place.files.has(path)) return { ...none, gone: true, unknown: false };
        const folders = FakeLinks.folder(path);
        const below = folders ? `/${folders}` : "";
        return {
            shown: `${found.top}${below}`,
            full: `${found.place.repo.root}${below}`,
            gone: false,
            unknown: false,
        };
    }

    /** Stands for another program that writes the file. */
    changeOnDisk(
        repoId: string,
        path: string,
        text: string,
        source: ChangeSource = "Outside",
    ): void {
        this.write(repoId, path, text, source);
    }

    setSyncState(repoId: string, state: SyncState): void {
        this.repo(repoId).sync = state;
        this.events.emitSyncState({ repo_id: repoId, state });
    }

    setSyncTrouble(repoId: string, trouble: SyncTrouble | null): void {
        if (trouble) this.troubles.set(repoId, trouble);
        else this.troubles.delete(repoId);
        this.events.emitSyncTrouble({ repo_id: repoId, trouble });
    }

    // As a tap on the notice of this repo.
    tapNotice(repoId: string): void {
        this.tapped = repoId;
        this.events.emitOpenSync();
    }

    async takeOpenSync(): Promise<string | null> {
        const repoId = this.tapped;
        this.tapped = null;
        return repoId;
    }

    async askNotices(): Promise<void> {
        this.noticesAsked += 1;
    }

    async takeOpenLink(): Promise<LinkAnswer | null> {
        this.linkTakes += 1;
        const link = this.openLink;
        this.openLink = null;
        return link;
    }

    async findLink(): Promise<LinkAnswer> {
        return this.openLink ?? { kind: "Unreadable" };
    }

    async listRepos(): Promise<Repo[]> {
        return Array.from(this.repos.values(), (entry) => structuredClone(entry.repo));
    }

    async addRepo(request: AddRepo): Promise<Repo> {
        const claimed = request.kind === "Clone" ? (request.waiting ?? null) : null;
        if (claimed === null) return this.listNew(request);
        if (this.claimed.has(claimed)) throw "This notebook is downloading already.";
        this.claimed.add(claimed);
        try {
            await Promise.resolve();
            const waiting = this.waitingRepos.find((entry) => entry.id === claimed);
            if (!waiting || this.repos.has(claimed)) throw "This notebook is not waiting any more.";
            return this.listNew(request, waiting);
        } finally {
            this.claimed.delete(claimed);
        }
    }

    // As Rust: the repo is listed while it still waits, and each change of a list is told.
    private listNew(request: AddRepo, waiting?: WaitingRepo): Repo {
        const id = waiting?.id ?? `repo-${this.repos.size + 1}`;
        const root = request.root ?? `C:/app-data/repos/${id}`;
        const made = request.kind === "New" ? request : null;
        const name = waiting?.name ?? made?.name ?? FakeLinks.title(root.replaceAll("\\", "/"));
        const added = this.emptyRepo(id, name, root);
        added.repo.settings.dye = made?.dye ?? null;
        added.repo.settings.icon = made?.icon ?? null;
        if (request.kind === "Open" && this.plainFolders.has(request.root)) {
            if (this.insideFolders.has(request.root) || !request.make) throw "not a git repository";
            this.plainFolders.delete(request.root);
        }
        const remote =
            request.kind === "Clone" || (request.kind === "Open" && this.remotes.has(request.root));
        // The backup decides for a repo that waited, not the request.
        // With no address the page never asks, and the switch starts on.
        const sync = waiting
            ? !this.unsynced.has(id)
            : !remote || ("sync" in request && request.sync);
        if (sync) {
            const settings = { ...added.repo.settings, sync_on: true, sync_branch: "main" };
            added.repo = { ...added.repo, settings };
        }
        // A clone and a folder with a remote have an address.
        if (remote) {
            const address = request.kind === "Clone" ? request.url : "";
            this.addresses.set(id, address || "https://git.example.com/you/notebook.git");
        }
        if (!remote) {
            this.onlyHere.add(id);
            added.sync = { kind: "Idle", at_ms: null, local: true };
        }
        if (waiting) added.repo.settings.color = waiting.color;
        this.repos.set(id, added);
        this.events.emitReposChanged();
        if (waiting) {
            this.waitingRepos.splice(this.waitingRepos.indexOf(waiting), 1);
            this.events.emitReposChanged();
            const missing = this.missingBranches.get(id);
            if (missing) this.events.emitBranchMissing({ repo_id: id, ...missing });
        }
        return structuredClone(added.repo);
    }

    private readonly claimed = new Set<string>();
    // The waiting repos that did not sync, and those whose branch is gone. A test adds to them.
    readonly unsynced = new Set<string>();
    readonly missingBranches = new Map<string, { wanted: string; used: string | null }>();

    async cancelClone(_cloneId: string): Promise<void> {}

    // What the git settings of the system hold. A test can take them away.
    identity: GitIdentity = { name: "Sample Person", email: "sample@example.invalid" };

    async gitIdentity(): Promise<GitIdentity> {
        return { ...this.identity };
    }

    // The repos that have no address, so their versions stay on this device.
    private readonly onlyHere = new Set<string>();

    // The folders that have a remote. A test adds to them.
    readonly remotes = new Set<string>();

    // The repos of a backup that are not downloaded. A test adds to them.
    readonly waitingRepos: WaitingRepo[] = [];

    async listWaitingRepos(): Promise<WaitingRepo[]> {
        return structuredClone(this.waitingRepos);
    }

    async removeWaitingRepo(id: string): Promise<void> {
        const at = this.waitingRepos.findIndex((entry) => entry.id === id);
        if (at >= 0) this.waitingRepos.splice(at, 1);
        this.events.emitReposChanged();
    }

    // The folders that have no git, and those inside a larger git folder. A test adds to them.
    readonly plainFolders = new Set<string>();
    readonly insideFolders = new Set<string>();

    async lookAtFolder(root: string): Promise<FolderCheck> {
        return {
            git: !this.plainFolders.has(root),
            remote: this.remotes.has(root),
            inside: this.insideFolders.has(root),
        };
    }

    async notebookPlace(name: string, parent: string | null): Promise<NotebookPlace> {
        if (!name.trim()) throw "A notebook needs a name.";
        const above = parent ?? "C:/samples/Documents";
        const shown = `${FakeLinks.title(above.replaceAll("\\", "/"))} / ${name}`;
        return { root: `${above}/${name}`, shown };
    }

    async removeRepo(repoId: string): Promise<void> {
        this.repos.delete(repoId);
        this.events.emitReposChanged();
    }

    async updateRepo(repoId: string, name: string, settings: RepoSettings): Promise<Repo> {
        const entry = this.repo(repoId);
        entry.repo = { ...entry.repo, name, settings: structuredClone(settings) };
        this.events.emitReposChanged();
        this.setSyncState(
            repoId,
            settings.sync_on
                ? { kind: "Idle", at_ms: null, local: this.onlyHere.has(repoId) }
                : { kind: "Off" },
        );
        return structuredClone(entry.repo);
    }

    /** The fake keeps no token, because nothing can read one. */
    async setRepoToken(repoId: string, _token: string | null): Promise<void> {
        this.repo(repoId);
    }

    // The address of each repo that has one. No server stands behind it.
    private readonly addresses = new Map<string, string>();

    async repoAddress(repoId: string): Promise<string | null> {
        this.repo(repoId);
        return this.addresses.get(repoId) ?? null;
    }

    async setRepoAddress(repoId: string, address: string): Promise<boolean> {
        const entry = this.repo(repoId);
        if (/^https?:\/\/[^/]*@/i.test(address)) {
            throw "The address holds a login or a token.";
        }
        const before = this.addresses.get(repoId);
        this.addresses.set(repoId, address);
        this.onlyHere.delete(repoId);
        if (!before && !entry.repo.settings.sync_on) {
            const settings = { ...entry.repo.settings, sync_on: true, sync_branch: "main" };
            entry.repo = { ...entry.repo, settings };
        }
        this.events.emitReposChanged();
        return !!before && new URL(before).host !== new URL(address).host;
    }

    // What the next connect gives. A test sets a failure.
    setupOutcome: SetupOutcome = { kind: "Done" };

    async connectSync(request: ConnectSync): Promise<SetupOutcome> {
        this.repo(request.repo_id);
        const outcome = this.setupOutcome;
        if (outcome.kind === "Done" || outcome.kind === "SendsLater") {
            await this.setRepoAddress(request.repo_id, request.address);
        }
        if (outcome.kind === "Done") {
            this.setSyncState(request.repo_id, {
                kind: "Idle",
                at_ms: this.tick(),
                local: false,
            });
        }
        return structuredClone(outcome);
    }

    async cancelConnect(_repoId: string): Promise<void> {}

    async getAppSettings(): Promise<AppSettings> {
        return { ...this.settings };
    }

    async setAppSettings(settings: AppSettings): Promise<AppSettings> {
        this.settings = { ...settings };
        return { ...this.settings };
    }

    async listTree(repoId: string): Promise<TreeEntry[]> {
        if (this.outsidePlaces.has(repoId)) throw "there is no such notebook";
        const entry = this.repo(repoId);
        const folders = new Set(entry.folders);
        for (const path of entry.files.keys()) {
            const parts = path.split("/").slice(0, -1);
            parts.forEach((_, index) => folders.add(parts.slice(0, index + 1).join("/")));
        }

        const visible = (path: string) => !path.split("/").some((part) => part.startsWith("."));
        const notes = Array.from(entry.files.keys()).filter((path) => path.endsWith(".md"));
        const rows: TreeEntry[] = [];
        for (const path of folders) {
            const count = notes.filter((note) => note.startsWith(`${path}/`)).length;
            rows.push(this.row(path, "Folder", 0, count));
        }
        for (const [path, file] of entry.files) {
            rows.push(this.row(path, this.kind(path), file.modified_ms, 0));
        }
        return rows.filter((row) => visible(row.path)).sort((a, b) => a.path.localeCompare(b.path));
    }

    async countNotes(repoId: string, folder?: string): Promise<number> {
        const tree = await FakeApi.prototype.listTree.call(this, repoId);
        const below = folder ? `${folder}/` : "";
        return tree.filter((entry) => entry.kind === "Note" && entry.path.startsWith(below)).length;
    }

    async openDocument(repoId: string, path: string): Promise<Document> {
        const file = this.existing(repoId, path);
        return {
            path,
            text: file.text,
            version: `v${file.version}`,
            line_end: "Lf",
            bom: false,
            read_only: null,
            modified_ms: file.modified_ms,
        };
    }

    async saveDocument(repoId: string, request: SaveRequest): Promise<SaveOutcome> {
        const file = this.repo(repoId).files.get(request.path);
        if (!file) return { kind: "Missing" };
        if (request.base_version !== `v${file.version}`) {
            return {
                kind: "DiskChanged",
                document: await this.openDocument(repoId, request.path),
            };
        }

        // Every offset is in the base text, so the last edit goes first.
        const edits = [...request.edits].sort((a, b) => b.from - a.from);
        const text = edits.reduce(
            (result, edit) => result.slice(0, edit.from) + edit.insert + result.slice(edit.to),
            file.text,
        );
        const saved = text === file.text ? file : this.write(repoId, request.path, text, "Saved");
        return { kind: "Saved", version: `v${saved.version}`, modified_ms: saved.modified_ms };
    }

    /** Keeps both texts whenever the two differ from the base. The real merge works by line. */
    async mergeDocument(repoId: string, request: MergeRequest): Promise<MergeOutcome> {
        // A note that went away comes back with the text of the person.
        const disk = this.repo(repoId).files.get(request.path)?.text ?? request.base_text;
        let beside: string | null = null;
        if (disk === request.base_text) {
            this.write(repoId, request.path, request.my_text, "Saved");
        } else if (disk !== request.my_text && request.my_text !== request.base_text) {
            beside = this.freePath(repoId, request.path);
            this.write(repoId, beside, disk, "Saved");
            this.write(repoId, request.path, request.my_text, "Saved");
        }
        return {
            document: await this.openDocument(repoId, request.path),
            kept_beside: beside,
        };
    }

    async createNote(repoId: string, folder: string | null, name: string): Promise<Document> {
        const path = this.freePath(repoId, this.join(folder, `${name}.md`));
        this.write(repoId, path, "", "Action");
        return this.openDocument(repoId, path);
    }

    async createFolder(repoId: string, folder: string | null, name: string): Promise<string> {
        const path = this.join(folder, name);
        this.repo(repoId).folders.add(path);
        this.events.emitRepoChanged({ repo_id: repoId, paths: [path], source: "Action" });
        return path;
    }

    async addFolder(repoId: string, folder: string | null, name: string): Promise<string> {
        return this.createFolder(repoId, folder, name);
    }

    async createIdea(repoId: string, text: string): Promise<Document> {
        const stamp = new Date(this.clock).toISOString().slice(0, 16).replace(/[T:]/g, ".");
        const inbox = this.repo(repoId).repo.settings.inbox_folder;
        const path = this.freePath(repoId, `${inbox}/${stamp}.md`);
        this.write(repoId, path, text, "Action");
        return this.openDocument(repoId, path);
    }

    async addAttachment(
        repoId: string,
        notePath: string,
        name: string,
        bytes: Uint8Array,
    ): Promise<Attachment> {
        const folder = FakeLinks.folder(notePath);
        const note = notePath.slice(notePath.lastIndexOf("/") + 1);
        const inside = /\.(html?|md)$/i.test(name) ? name : `.attachments/${note}/${name}`;
        const path = this.freePath(repoId, this.join(folder || null, inside));
        this.write(repoId, path, new TextDecoder().decode(bytes), "Action");
        return { path, insert: FakeLinks.added(folder, path) };
    }

    async addFile(
        repoId: string,
        folder: string | null,
        within: string[],
        name: string,
        bytes: Uint8Array,
    ): Promise<string> {
        const path = this.freePath(repoId, this.join(folder, [...within, name].join("/")));
        this.write(repoId, path, new TextDecoder().decode(bytes), "Action");
        return path;
    }

    async renamePreview(repoId: string, from: string, to: string): Promise<RenamePreview> {
        const links = this.links(repoId).filter((link) => this.isWithin(link.to_path, from));
        const notes = new Set(links.map((link) => link.from_path)).size;
        const changed = links.filter(
            (link) =>
                !this.isWithin(link.from_path, from) && this.rewritten(link, from, to) !== link.raw,
        );
        const others = [...new Set(changed.map((link) => link.from_path))];
        return { from, to, notes, links: links.length, others, locked: [], unread: [] };
    }

    /** The link as it reads after the move: a path follows, and a name alone only a new name. */
    private rewritten(link: Link, from: string, to: string): string {
        const target = (to + (link.to_path ?? from).slice(from.length)).replace(/\.md$/, "");
        const named = link.raw.includes("/") ? target : FakeLinks.title(target);
        return link.raw.replace(/^\[\[[^\]|#]+/, `[[${named}`);
    }

    async renameEntry(repoId: string, from: string, to: string): Promise<RenamePreview> {
        const preview = await this.renamePreview(repoId, from, to);
        const entry = this.repo(repoId);
        const moved = (path: string) => to + path.slice(from.length);
        const links = this.links(repoId).filter((link) => this.isWithin(link.to_path, from));

        for (const link of links.reverse()) {
            const file = this.existing(repoId, link.from_path);
            const raw = this.rewritten(link, from, to);
            const text = file.text.slice(0, link.start) + raw + file.text.slice(link.end);
            this.write(repoId, link.from_path, text, "Action");
        }

        for (const [path, file] of Array.from(entry.files)) {
            if (this.isWithin(path, from)) {
                entry.files.delete(path);
                entry.files.set(moved(path), file);
            }
        }
        this.events.emitRepoChanged({ repo_id: repoId, paths: [from, to], source: "Action" });
        this.moveLook(repoId, from, to);
        return preview;
    }

    async duplicateEntry(repoId: string, path: string): Promise<string> {
        const copy = this.freePath(repoId, path);
        this.write(repoId, copy, this.existing(repoId, path).text, "Action");
        return copy;
    }

    async deleteEntry(repoId: string, path: string): Promise<TrashItem> {
        const entry = this.repo(repoId);
        const file = this.existing(repoId, path);
        const item: TrashItem = {
            id: `trash-${this.tick()}`,
            path,
            deleted_ms: this.clock,
            size: new TextEncoder().encode(file.text).length,
        };
        entry.trash.unshift({ item, file });
        entry.files.delete(path);
        this.events.emitRepoChanged({ repo_id: repoId, paths: [path], source: "Action" });
        const look = entry.look;
        const pins = look.pins.filter((pin) => !this.isWithin(pin, path));
        const sets = Object.fromEntries(
            Object.entries(look.sets)
                .filter(([folder]) => !this.isWithin(folder, path))
                .map(([folder, { cover }]) => [
                    folder,
                    { cover: this.isWithin(cover, path) ? null : cover },
                ]),
        );
        this.changeLook(repoId, { ...look, pins, sets });
        return { ...item };
    }

    async listTrash(repoId: string): Promise<TrashItem[]> {
        return this.repo(repoId).trash.map((entry) => ({ ...entry.item }));
    }

    async restoreTrash(repoId: string, id: string): Promise<string> {
        const entry = this.repo(repoId);
        const index = entry.trash.findIndex((trashed) => trashed.item.id === id);
        if (index < 0) throw "the item is not in the trash";
        const [{ item, file }] = entry.trash.splice(index, 1);
        const path = this.freePath(repoId, item.path);
        this.write(repoId, path, file.text, "Action");
        return path;
    }

    async revealEntry(): Promise<void> {}

    async openExternal(): Promise<void> {}

    async openWith(): Promise<OpenWithOutcome> {
        return { kind: "Opened" };
    }

    async noteLinks(repoId: string, path: string): Promise<NoteLinks> {
        const all = this.links(repoId);
        return {
            outgoing: all.filter((link) => link.from_path === path),
            // A file in no notebook has no index, so nothing is known to link to it.
            incoming: repoId.startsWith("outside:")
                ? []
                : all.filter((link) => link.to_path === path),
        };
    }

    async resolveLink(repoId: string, raw: string, fromPath = ""): Promise<ResolvedLink> {
        return FakeLinks.resolve(raw, this.paths(repoId), fromPath);
    }

    async linkTo(repoId: string, _fromPath: string, toPath: string): Promise<string> {
        const name = `[[${FakeLinks.title(toPath)}]]`;
        const alone = FakeLinks.resolve(name, this.paths(repoId)).choices.length === 0;
        return alone ? name : `[[${toPath.replace(/\.md$/, "")}]]`;
    }

    async appendLink(repoId: string, path: string, target: string): Promise<Document> {
        const text = this.existing(repoId, path).text;
        const gap = text.endsWith("\n") || text === "" ? "" : "\n";
        this.write(repoId, path, `${text}${gap}[[${FakeLinks.title(target)}]]\n`, "Action");
        return this.openDocument(repoId, path);
    }

    async getGraph(repoId: string): Promise<GraphData> {
        const edges = new Map<string, GraphEdge>();
        for (const link of this.links(repoId)) {
            const to = link.to_path;
            if (!to?.endsWith(".md") || to === link.from_path) continue;
            const [a, b] = [link.from_path, to].sort();
            const edge = edges.get(`${a}\n${b}`) ?? { a, b, links: [] };
            edge.links.push(link);
            edges.set(`${a}\n${b}`, edge);
        }

        const all = Array.from(edges.values());
        const nodes = this.paths(repoId)
            .filter((path) => path.endsWith(".md"))
            .map((path) => ({
                path,
                title: FakeLinks.title(path),
                folder: FakeLinks.folder(path),
                links: all.filter((edge) => edge.a === path || edge.b === path).length,
            }));
        return { nodes, edges: all };
    }

    async getGraphLayout(repoId: string): Promise<GraphLayout> {
        return structuredClone(this.repo(repoId).layout);
    }

    async setGraphLayout(repoId: string, change: GraphLayoutChange): Promise<void> {
        const layout = this.repo(repoId).layout;
        const gone = new Set([...change.released, ...change.placed.map((node) => node.path)]);
        const folders = new Set([...layout.left_out, ...change.left_out]);
        change.shown.forEach((folder) => folders.delete(folder));
        this.repo(repoId).layout = {
            placed: [
                ...layout.placed.filter((node) => !gone.has(node.path)),
                ...structuredClone(change.placed),
            ],
            left_out: [...folders].sort(),
            damaged_copy: null,
        };
    }

    async getLook(repoId: string): Promise<LookData> {
        return structuredClone(this.repo(repoId).look);
    }

    async setFolderLook(repoId: string, change: FolderLookChange): Promise<void> {
        const look = this.repo(repoId).look;
        const folders = { ...look.folders };
        const folder = { ...(folders[change.path] ?? { icon: null, color: null, hidden: false }) };
        if (change.kind === "Icon") folder.icon = change.icon;
        else if (change.kind === "Color") folder.color = change.color;
        else folder.hidden = change.hidden;
        if (folder.icon || folder.color || folder.hidden) folders[change.path] = folder;
        else delete folders[change.path];
        this.changeLook(repoId, { ...look, folders });
    }

    async setPin(repoId: string, path: string, pinned: boolean): Promise<void> {
        const look = this.repo(repoId).look;
        const others = look.pins.filter((pin) => pin !== path);
        const pins = pinned ? [...others, path].sort() : others;
        this.changeLook(repoId, { ...look, pins });
    }

    async setCover(repoId: string, path: string, cover: string | null): Promise<void> {
        const look = this.repo(repoId).look;
        const covers = { ...look.covers };
        if (cover === null) delete covers[path];
        else covers[path] = cover;
        this.changeLook(repoId, { ...look, covers });
    }

    async markSet(repoId: string, path: string, marked: boolean): Promise<void> {
        const look = this.repo(repoId).look;
        const sets = { ...look.sets };
        if (marked) sets[path] ??= { cover: null };
        else delete sets[path];
        this.changeLook(repoId, { ...look, sets });
    }

    async chooseSetCover(repoId: string, path: string, cover: string | null): Promise<void> {
        const look = this.repo(repoId).look;
        const inSet = cover?.startsWith(`${path}/`) && this.repo(repoId).files.has(cover);
        if (cover !== null && !inSet) throw "the cover of a set is a file in its folder";
        if (!look.sets[path]) {
            if (cover !== null) throw "the folder is not marked as a set";
            return;
        }
        this.changeLook(repoId, { ...look, sets: { ...look.sets, [path]: { cover } } });
    }

    /** The rules of the Rust search in the plainest way. A page is found by its name only. */
    async search(request: SearchRequest): Promise<SearchResponse> {
        const words = this.words(request.query);
        // A word that is asked twice counts once in the text.
        const once = [...new Set(words)];
        const kinds: SearchKind[] = request.kinds.length ? request.kinds : ["Note", "Artifact"];
        const fields: SearchField[] = request.fields.length
            ? request.fields
            : ["Title", "Folder", "Text"];
        const from = request.from_path === null ? null : FakeLinks.folder(request.from_path);
        const below = request.folder ? `${request.folder}/` : "";

        const found: { hit: SearchHit; level: number; left: number }[] = [];
        for (const repoId of request.repo_ids) {
            if (!kinds.some((kind) => kind !== "Notebook")) break;
            for (const [path, file] of this.repo(repoId).files) {
                const kind = this.kind(path);
                // The note that asks is not an answer to itself.
                if (path === request.from_path || !path.startsWith(below)) continue;
                if (!kinds.includes(kind === "Note" ? "Note" : "Artifact")) continue;
                const title = FakeLinks.title(path);
                const name = fields.includes("Title") ? this.fold(title) : "";
                // Only the folders below the asked one count for a word.
                const inside = FakeLinks.folder(path.slice(below.length));
                const folder = fields.includes("Folder") ? this.fold(inside) : "";
                const text = fields.includes("Text") && kind === "Note" ? file.text : "";
                const folded = this.fold(text);
                const left = words.filter((w) => !name.includes(w) && !folder.includes(w));
                if (!left.every((word) => folded.includes(word))) continue;

                const query = words.join(" ");
                let level = 2;
                if (left.length) level = 5;
                else if (words.length && name === query) level = 0;
                else if (words.length && name.startsWith(query)) level = 1;
                else if (!words.every((word) => name.includes(word))) {
                    // A title of typed words only, or one of them as a whole.
                    const only =
                        words.includes(name) ||
                        name.split(" ").every((part) => words.includes(part));
                    if (name && only) level = 3;
                    else level = words.some((word) => name.includes(word)) ? 4 : 6;
                }
                if (level === 6 && words.every((word) => folded.includes(word))) level = 5;
                const group = level === 5 ? "Text" : level === 6 ? "Folder" : "Name";

                const matches = once.reduce((sum, w) => sum + folded.split(w).length - 1, 0);
                const lines = text.split("\n");
                const excerpt = matches
                    ? (lines.find((line) => words.some((w) => this.fold(line).includes(w))) ?? "")
                    : "";
                const ranges = once
                    .map((word) => [this.fold(excerpt).indexOf(word), word.length])
                    .filter(([at]) => at >= 0)
                    .map(([at, length]): [number, number] => [at, at + length])
                    .sort((a, b) => a[0] - b[0]);
                const hit: SearchHit = {
                    repo_id: repoId,
                    path,
                    title,
                    kind,
                    group,
                    matches,
                    excerpt,
                    at: ranges.length ? text.indexOf(excerpt) + ranges[0][0] : null,
                    ranges,
                    modified_ms: file.modified_ms,
                    insert: from === null ? null : `[[${title}]]`,
                };
                found.push({ hit, level, left: left.length });
            }
        }

        const elsewhere = (hit: SearchHit) =>
            Number(from !== null && FakeLinks.folder(hit.path) !== from);
        const newest = (a: SearchHit, b: SearchHit) =>
            b.modified_ms - a.modified_ms ||
            a.title.localeCompare(b.title) ||
            a.path.localeCompare(b.path);
        found.sort((a, b) => {
            if (!words.length) return newest(a.hit, b.hit);
            return (
                a.level - b.level ||
                a.left - b.left ||
                (a.level === 5 ? b.hit.matches - a.hit.matches : 0) ||
                elsewhere(a.hit) - elsewhere(b.hit) ||
                newest(a.hit, b.hit)
            );
        });
        const hits = found.map((entry) => entry.hit);
        const notebooks = kinds.includes("Notebook")
            ? request.repo_ids.filter((id) => {
                  const name = this.fold(this.repo(id).repo.name);
                  return words.every((word) => name.includes(word));
              })
            : [];
        return {
            hits: request.limit ? hits.slice(0, request.limit) : hits,
            found: hits.length,
            matches: hits.reduce((sum, hit) => sum + hit.matches, 0),
            notes: hits.filter((hit) => hit.kind === "Note").length,
            notebooks,
            folders: kinds.includes("Folder") ? await this.folders(request) : [],
        };
    }

    /** The rules of the folder search in the plainest way. */
    private async folders(request: SearchRequest): Promise<FolderHit[]> {
        // Words with a slash are a path, and the last part is for the name of the folder.
        const typed = request.query
            .split("/")
            .map((part) => part.trim())
            .filter((part) => part);
        const parts = typed.map((part) => this.words(part));
        const words = parts.at(-1) ?? [];
        const whole = typed.map((part) => this.fold(part)).join("/");
        const query = words.join(" ");
        const moving = request.moving;
        const found: { hit: FolderHit; rank: number[] }[] = [];
        for (const repoId of request.repo_ids) {
            const tree = await FakeApi.prototype.listTree.call(this, repoId);
            const files = tree.filter((one) => one.kind === "Note" || one.kind === "Artifact");
            const folders = tree.filter((one) => one.kind === "Folder").map((one) => one.path);
            for (const path of ["", ...folders]) {
                const moves = moving.some((one) => path === one || path.startsWith(`${one}/`));
                const holds = moving.every((one) => FakeLinks.folder(one) === path);
                if (moves || (moving.length && holds)) continue;
                const name = this.fold(path.slice(path.lastIndexOf("/") + 1));
                const parent = this.fold(FakeLinks.folder(path));
                if (parts.length > 1) {
                    // Each part before the last one takes a later name of the path.
                    const above = parent.split("/");
                    let at = 0;
                    const holds = parts.slice(0, -1).every((part) => {
                        while (at < above.length) {
                            const one = above[at++];
                            if (part.every((w) => one.includes(w))) return true;
                        }
                        return false;
                    });
                    if (!holds || !words.every((w) => name.includes(w))) continue;
                } else if (!words.every((w) => name.includes(w) || parent.includes(w))) continue;
                const level = !words.every((w) => name.includes(w))
                    ? 2
                    : name.startsWith(query)
                      ? 0
                      : 1;
                const full = words.every((w) => ` ${name} `.includes(` ${w} `));
                const count = files.filter((one) =>
                    path ? one.path.startsWith(`${path}/`) : !one.path.includes("/"),
                ).length;
                const rank = words.length
                    ? [Number(this.fold(path) !== whole), level, Number(!full), path.length]
                    : [];
                found.push({ hit: { path, files: count }, rank });
            }
        }
        // The sort is stable, so the order of the file list decides last.
        found.sort((a, b) => {
            const at = a.rank.findIndex((value, index) => value !== b.rank[index]);
            return at < 0 ? 0 : a.rank[at] - b.rank[at];
        });
        return found.map((one) => one.hit);
    }

    async syncNow(repoId: string): Promise<SyncState> {
        if (this.repo(repoId).sync.kind !== "Off") {
            this.setSyncState(repoId, {
                kind: "Idle",
                at_ms: this.tick(),
                local: this.onlyHere.has(repoId),
            });
        }
        return this.getSyncState(repoId);
    }

    async getSyncState(repoId: string): Promise<SyncState> {
        return structuredClone(this.repo(repoId).sync);
    }

    async getSyncTrouble(repoId: string): Promise<SyncTrouble | null> {
        return structuredClone(this.troubles.get(repoId) ?? null);
    }

    async answerDeletions(repoId: string, answer: DeletionAnswer): Promise<SyncState> {
        if (answer !== "Later") {
            this.setSyncState(repoId, { kind: "Idle", at_ms: this.tick(), local: false });
        }
        return this.getSyncState(repoId);
    }

    async answerConflict(
        repoId: string,
        path: string,
        _answer: ConflictAnswer,
    ): Promise<SyncState> {
        const state = this.repo(repoId).sync;
        if (state.kind === "NeedsYou") {
            const conflicts = state.conflicts.filter((conflict) => conflict.path !== path);
            const done = conflicts.length === 0 && !state.deletions && !state.author_missing;
            this.setSyncState(
                repoId,
                done ? { kind: "Idle", at_ms: this.tick(), local: false } : { ...state, conflicts },
            );
        }
        return this.getSyncState(repoId);
    }

    async listHidden(): Promise<HiddenGroup[]> {
        return [
            {
                folder: "Drafts",
                files: 3,
                size: 48_200,
                rule: { file: ".gitignore", line: 2, pattern: "Drafts/" },
            },
        ];
    }

    async keepHidden(): Promise<void> {}

    async syncHistory(): Promise<HistoryEntry[]> {
        return [
            {
                id: "1f0c2a9",
                at_ms: this.clock,
                device: "Phone",
                message: "Update 2 files from Phone",
                files: [
                    { path: "Garden/Herbs.md", change: "Modified", from: null, lines: 4 },
                    {
                        path: "Kitchen/Jam.md",
                        change: "Renamed",
                        from: "Kitchen/Preserves.md",
                        lines: 1,
                    },
                ],
            },
        ];
    }

    /** What `historyChange` answers. A test sets its own. */
    historyChangeAnswer: HistoryChange = {
        before: { id: "7c41d0e", path: "Garden/Herbs.md" },
        after: { id: "1f0c2a9", path: "Garden/Herbs.md" },
        text: {
            parts: [
                { change: "Removed", text: "Water the mint weekly." },
                { change: "Added", text: "Water the mint daily." },
                { change: "Same", text: "\n" },
            ],
        },
        present: true,
    };

    async historyChange(_repoId: string, _entryId: string, _path: string): Promise<HistoryChange> {
        return this.historyChangeAnswer;
    }

    async noteDates(repoId: string, path: string): Promise<NoteDates> {
        const { modified_ms } = this.existing(repoId, path);
        return { created_ms: null, committed: false, updated_ms: modified_ms };
    }

    async noteVersions(_repoId: string, _path: string, limit: number): Promise<NoteVersions> {
        const { versions, more, cut, unkept } = this.noteVersionList;
        return {
            versions: versions.slice(0, limit),
            more: more || versions.length > limit,
            cut,
            unkept,
        };
    }

    async noteVersion(
        _repoId: string,
        _path: string,
        _id: string | null,
        _since: VersionPlace | null,
    ): Promise<VersionText> {
        return this.noteVersionText;
    }

    async bringBackVersion(
        repoId: string,
        path: string,
        _id: string,
        _versionPath: string,
    ): Promise<BroughtBack> {
        const entry = this.repo(repoId);
        const file = entry.files.get(path);
        if (file?.text === this.broughtText) return { trash_id: null };
        let trash_id: string | null = null;
        if (file) {
            trash_id = `trash-${this.tick()}`;
            const size = new TextEncoder().encode(file.text).length;
            const item: TrashItem = { id: trash_id, path, deleted_ms: this.clock, size };
            entry.trash.unshift({ item, file });
        }
        this.write(repoId, path, this.broughtText, "Action");
        return { trash_id };
    }

    async undoBringBack(
        repoId: string,
        path: string,
        _id: string,
        _versionPath: string,
        trashId: string,
    ): Promise<boolean> {
        const entry = this.repo(repoId);
        const index = entry.trash.findIndex((trashed) => trashed.item.id === trashId);
        if (index < 0 || entry.files.get(path)?.text !== this.broughtText) return false;
        const [{ file }] = entry.trash.splice(index, 1);
        this.write(repoId, path, file.text, "Action");
        return true;
    }

    /** What `noteOpened` answers, by path. A test sets its own. */
    noteChanges = new Map<string, NoteChange>();

    /** What `noteChangeText` answers for a path with a change. A test sets its own. */
    noteChangeVersion: VersionText = {
        parts: [
            { change: "Removed", text: "Water the mint weekly." },
            { change: "Added", text: "Water the mint daily." },
            { change: "Same", text: "\n" },
        ],
    };

    /** The paths that the page said were opened, and those that it said were read. */
    notesOpened: string[] = [];
    notesRead: string[] = [];

    async noteOpened(_repoId: string, path: string): Promise<NoteChange | null> {
        this.notesOpened.push(path);
        return this.noteChanges.get(path) ?? null;
    }

    async noteRead(_repoId: string, path: string): Promise<void> {
        this.notesRead.push(path);
        this.noteChanges.delete(path);
    }

    async noteChangeText(_repoId: string, path: string): Promise<VersionText> {
        if (!this.noteChanges.has(path)) throw "There is no earlier text of this note.";
        return this.noteChangeVersion;
    }

    /** Writes `broughtText`. The version is that text itself, which no page looks into. */
    async bringBackReadText(repoId: string, path: string): Promise<OldTextBack> {
        if (!this.noteChanges.has(path)) throw "This note has no change to take back.";
        const { trash_id } = await this.bringBackVersion(repoId, path, "", "");
        this.noteChanges.delete(path);
        return { trash_id, version: this.broughtText };
    }

    async undoReadText(
        repoId: string,
        path: string,
        version: string,
        trashId: string,
    ): Promise<boolean> {
        if (version !== this.broughtText) return false;
        return this.undoBringBack(repoId, path, "", "", trashId);
    }

    async restoreVersion(repoId: string, _entryId: string, path: string): Promise<void> {
        this.write(repoId, path, this.existing(repoId, path).text, "Action");
    }

    /** The notebooks of the notes that the page said were left. */
    notesLeft: string[] = [];

    async noteLeft(repoId: string): Promise<void> {
        this.notesLeft.push(repoId);
    }

    async listArtifacts(repoId: string): Promise<ArtifactItem[]> {
        return Array.from(this.repo(repoId).files)
            .map(([path, file]) => ({
                path,
                name: path.slice(path.lastIndexOf("/") + 1),
                kind: this.kind(path),
                modified_ms: file.modified_ms,
                preview: this.kind(path) === "Image" ? this.dataUrl(path, file.text) : null,
                waits: false,
            }))
            .filter((item) => item.kind !== "Note" && item.kind !== "Other");
    }

    async artifactAccess(repoId: string, path: string): Promise<ArtifactAccess> {
        const url = this.dataUrl(path, this.existing(repoId, path).text);
        return { url, external: this.settings.external_content, restart: false, ask: false };
    }

    async pastPage(_repoId: string, place: VersionPlace): Promise<ArtifactAccess> {
        const url = this.dataUrl(place.path, `<p>${place.id}</p>`);
        return { url, external: this.settings.external_content, restart: false, ask: false };
    }

    /** The fake takes no pictures. A test sets its own answer. */
    async pastPicture(_repoId: string, _place: VersionPlace): Promise<string | null> {
        return null;
    }

    async textHead(repoId: string, path: string): Promise<string | null> {
        const { text } = this.existing(repoId, path);
        if (text.includes("\0")) return null;
        return text.split(/\r?\n/).slice(0, 30).join("\n");
    }

    /** The fake takes no pictures. */
    async artifactPreview(): Promise<string | null> {
        return null;
    }

    // The fake has no window that keeps a setting.
    async restartNeeded(): Promise<boolean> {
        return false;
    }

    async artifactStorageGet(repoId: string, path: string, key: string): Promise<string | null> {
        return this.storage.get(`${repoId}\n${path}\n${key}`) ?? null;
    }

    async artifactStorageSet(
        repoId: string,
        path: string,
        key: string,
        value: string | null,
    ): Promise<void> {
        const full = `${repoId}\n${path}\n${key}`;
        if (value === null) this.storage.delete(full);
        else this.storage.set(full, value);
    }

    async loadRemoteImage(): Promise<string> {
        return this.dataUrl(FakeNotes.IMAGE_PATH, FakeNotes.files().get(FakeNotes.IMAGE_PATH)!);
    }

    async artifactStorageAll(repoId: string, path: string): Promise<Record<string, string>> {
        const prefix = `${repoId}\n${path}\n`;
        return Object.fromEntries(
            Array.from(this.storage)
                .filter(([key]) => key.startsWith(prefix))
                .map(([key, value]) => [key.slice(prefix.length), value]),
        );
    }

    async artifactStorageClear(repoId: string, path: string): Promise<void> {
        const keys = Object.keys(await this.artifactStorageAll(repoId, path));
        keys.forEach((key) => this.storage.delete(`${repoId}\n${path}\n${key}`));
    }

    async fileUrl(repoId: string, path: string): Promise<string> {
        return this.dataUrl(path, this.existing(repoId, path).text);
    }

    private emptyRepo(id: string, name: string, root: string): FakeRepo {
        return {
            repo: {
                id,
                name,
                root,
                missing: false,
                settings: {
                    color: "Purple",
                    dye: null,
                    icon: null,
                    sync_on: false,
                    sync_branch: null,
                    sync_idle_secs: 30,
                    commit_message: "Update {files} from {device}",
                    deletion_limit: 20,
                    inbox_folder: "Inbox",
                },
            },
            files: new Map(),
            folders: new Set(),
            trash: [],
            layout: { placed: [], left_out: [], damaged_copy: null },
            look: { folders: {}, pins: [], covers: {}, sets: {} },
            sync: { kind: "Off" },
        };
    }

    private repo(repoId: string): FakeRepo {
        const entry = this.repos.get(repoId) ?? this.outsidePlaces.get(repoId)?.place;
        if (!entry) throw "there is no such notebook";
        return entry;
    }

    /** Tells of a change only when there is one, as the real service does. */
    private changeLook(repoId: string, look: LookData): void {
        const entry = this.repo(repoId);
        const sorted: LookData = {
            folders: this.byPath(look.folders),
            pins: look.pins,
            covers: this.byPath(look.covers),
            sets: this.byPath(look.sets),
        };
        if (JSON.stringify(sorted) === JSON.stringify(entry.look)) return;
        entry.look = sorted;
        this.events.emitRepoChanged({
            repo_id: repoId,
            paths: [".folium/look.json"],
            source: "Action",
        });
        this.events.emitLookChanged({ repo_id: repoId });
    }

    private moveLook(repoId: string, from: string, to: string): void {
        const { folders, pins, covers, sets } = this.repo(repoId).look;
        const within = (path: string) => this.isWithin(path, from);
        const covered = Object.entries(covers).flat();
        const setPaths = Object.entries(sets).flatMap(([path, { cover }]) => [path, cover ?? path]);
        if (![...Object.keys(folders), ...pins, ...covered, ...setPaths].some(within)) return;
        const moved = (path: string) => (within(path) ? to + path.slice(from.length) : path);
        // What is still said about the new place is about something that is gone.
        const stays = (path: string) => within(path) || !this.isWithin(path, to);
        this.changeLook(repoId, {
            folders: Object.fromEntries(
                Object.entries(folders)
                    .filter(([path]) => stays(path))
                    .map(([path, folder]) => [moved(path), folder]),
            ),
            pins: pins.filter(stays).map(moved).sort(),
            covers: Object.fromEntries(
                Object.entries(covers)
                    .filter(([path]) => stays(path))
                    .map(([path, cover]) => [moved(path), moved(cover)]),
            ),
            sets: Object.fromEntries(
                Object.entries(sets)
                    .filter(([path]) => stays(path))
                    .map(([path, { cover }]) => {
                        const folder = moved(path);
                        const next = cover === null ? null : moved(cover);
                        return [folder, { cover: next?.startsWith(`${folder}/`) ? next : null }];
                    }),
            ),
        });
    }

    private byPath<T>(items: Record<string, T>): Record<string, T> {
        return Object.fromEntries(Object.entries(items).sort(([a], [b]) => (a < b ? -1 : 1)));
    }

    private existing(repoId: string, path: string): FakeFile {
        const file = this.repo(repoId).files.get(path);
        if (!file) throw "there is no such file";
        return file;
    }

    private file(text: string, version = 1): FakeFile {
        return { text, version, modified_ms: this.tick() };
    }

    private write(repoId: string, path: string, text: string, source: ChangeSource): FakeFile {
        const files = this.repo(repoId).files;
        const before = files.get(path)?.version ?? this.removed.get(`${repoId}\n${path}`) ?? 0;
        const file = this.file(text, before + 1);
        files.set(path, file);
        this.tellChange(repoId, path, source);
        return file;
    }

    // As Rust: an outside file has its own event, and the writes of Folium are silent.
    private tellChange(repoId: string, path: string, source: ChangeSource): void {
        const changed = { repo_id: repoId, paths: [path], source };
        if (!this.outsidePlaces.has(repoId)) this.events.emitRepoChanged(changed);
        else if (source === "Outside") this.events.emitOutsideChanged(changed);
    }

    private tick(): number {
        this.clock += 60_000;
        return this.clock;
    }

    private paths(repoId: string): string[] {
        return Array.from(this.repo(repoId).files.keys()).sort();
    }

    private links(repoId: string): Link[] {
        const paths = this.paths(repoId);
        return paths
            .filter((path) => path.endsWith(".md"))
            .flatMap((path) => FakeLinks.inNote(path, this.existing(repoId, path).text, paths));
    }

    private join(folder: string | null, name: string): string {
        return folder ? `${folder}/${name}` : name;
    }

    private freePath(repoId: string, wanted: string): string {
        const files = this.repo(repoId).files;
        const inName = wanted.lastIndexOf(".");
        const dot = inName > wanted.lastIndexOf("/") + 1 ? inName : wanted.length;
        let path = wanted;
        for (let number = 2; files.has(path); number += 1) {
            path = `${wanted.slice(0, dot)} ${number}${wanted.slice(dot)}`;
        }
        return path;
    }

    private isWithin(path: string | null, entry: string): boolean {
        return path === entry || (path?.startsWith(`${entry}/`) ?? false);
    }

    private kind(path: string): EntryKind {
        if (path.endsWith(".md")) return "Note";
        if (path.endsWith(".html")) return "Artifact";
        if (/\.(png|jpe?g|gif|webp|svg)$/i.test(path)) return "Image";
        if (path.endsWith(".pdf")) return "Pdf";
        return TextEndings.holds(path) ? "Text" : "Other";
    }

    private row(path: string, kind: EntryKind, modified: number, notes: number): TreeEntry {
        return {
            path,
            name: path.slice(path.lastIndexOf("/") + 1),
            kind,
            modified_ms: modified,
            note_count: notes,
            ignored: false,
        };
    }

    private dataUrl(path: string, text: string): string {
        const type = path.endsWith(".svg") ? "image/svg+xml" : "text/html";
        return `data:${type};charset=utf-8,${encodeURIComponent(text)}`;
    }

    /** Lower case with no accents, one code unit for one, so offsets stay true. */
    private fold(text: string): string {
        return text
            .split("")
            .map((unit) => unit.normalize("NFD")[0].toLowerCase()[0])
            .join("");
    }

    /** Words are split at spaces, and words in quotes stay together. */
    private words(query: string): string[] {
        return Array.from(query.matchAll(/"([^"]*)"|(\S+)/g), (match) =>
            this.fold(match[1] ?? match[2]),
        ).filter((word) => word.trim() !== "");
    }
}
