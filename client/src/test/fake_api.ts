import type {
    AddRepo,
    AppSettings,
    ArtifactAccess,
    ArtifactItem,
    Attachment,
    ChangeSource,
    ConflictAnswer,
    DeletionAnswer,
    Document,
    EntryKind,
    FolderLookChange,
    GitIdentity,
    GraphData,
    GraphEdge,
    GraphLayout,
    GraphLayoutChange,
    HiddenGroup,
    HistoryEntry,
    Link,
    LinkChoice,
    LookData,
    MergeOutcome,
    MergeRequest,
    NoteDates,
    NoteLinks,
    RenamePreview,
    Repo,
    RepoSettings,
    ResolvedLink,
    SaveOutcome,
    SaveRequest,
    SearchHit,
    SearchRequest,
    SearchResponse,
    SyncState,
    SyncTrouble,
    TrashItem,
    TreeEntry,
} from "../js/bindings";
import type { Api } from "../js/app/services/Api";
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
    private tapped: string | null = null;
    private readonly troubles = new Map<string, SyncTrouble>();
    private settings: AppSettings = {
        device_name: "This computer",
        show_marks: false,
        external_content: false,
        author_name: null,
        author_email: null,
    };
    private clock = Date.UTC(2026, 0, 15, 9, 0);

    constructor(readonly events: FakeApiEvents = new FakeApiEvents()) {
        const sample = this.emptyRepo(FakeApi.REPO_ID, "Sample notes", "C:/samples/notes");
        for (const [path, text] of FakeNotes.files()) {
            sample.files.set(path, this.file(text));
        }
        this.repos.set(FakeApi.REPO_ID, sample);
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

    async listRepos(): Promise<Repo[]> {
        return Array.from(this.repos.values(), (entry) => structuredClone(entry.repo));
    }

    async addRepo(request: AddRepo): Promise<Repo> {
        const id = `repo-${this.repos.size + 1}`;
        const root = request.root ?? `C:/app-data/repos/${id}`;
        const name = FakeLinks.title(root.replaceAll("\\", "/"));
        const added = this.emptyRepo(id, name, root);
        const remote =
            request.kind === "Clone" || (request.kind === "Open" && this.remotes.has(request.root));
        if (request.kind !== "New" && request.sync && remote) {
            const settings = { ...added.repo.settings, sync_on: true, sync_branch: "main" };
            added.repo = { ...added.repo, settings };
        }
        this.repos.set(id, added);
        this.events.emitReposChanged();
        return structuredClone(added.repo);
    }

    async cancelClone(_cloneId: string): Promise<void> {}

    // What the git settings of the system hold. A test can take them away.
    identity: GitIdentity = { name: "Sample Person", email: "sample@example.invalid" };

    async gitIdentity(): Promise<GitIdentity> {
        return { ...this.identity };
    }

    // The folders that have a remote. A test adds to them.
    readonly remotes = new Set<string>();

    async folderSyncs(root: string): Promise<boolean> {
        return this.remotes.has(root);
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
            settings.sync_on ? { kind: "Idle", at_ms: null } : { kind: "Off" },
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
        if (!before && !entry.repo.settings.sync_on) {
            const settings = { ...entry.repo.settings, sync_on: true, sync_branch: "main" };
            entry.repo = { ...entry.repo, settings };
        }
        this.events.emitReposChanged();
        return !!before && new URL(before).host !== new URL(address).host;
    }

    async getAppSettings(): Promise<AppSettings> {
        return { ...this.settings };
    }

    async setAppSettings(settings: AppSettings): Promise<AppSettings> {
        this.settings = { ...settings };
        return { ...this.settings };
    }

    async listTree(repoId: string): Promise<TreeEntry[]> {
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
        return { from, to, notes, links: links.length, unread: [] };
    }

    async renameEntry(repoId: string, from: string, to: string): Promise<RenamePreview> {
        const preview = await this.renamePreview(repoId, from, to);
        const entry = this.repo(repoId);
        const moved = (path: string) => to + path.slice(from.length);
        const links = this.links(repoId).filter((link) => this.isWithin(link.to_path, from));

        for (const link of links.reverse()) {
            const file = this.existing(repoId, link.from_path);
            const target = moved(link.to_path ?? from).replace(/\.md$/, "");
            const named = link.raw.includes("/") ? target : FakeLinks.title(target);
            const raw = link.raw.replace(/^\[\[[^\]|#]+/, `[[${named}`);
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
        this.changeLook(repoId, { ...look, pins });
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

    async noteLinks(repoId: string, path: string): Promise<NoteLinks> {
        const all = this.links(repoId);
        return {
            outgoing: all.filter((link) => link.from_path === path),
            incoming: all.filter((link) => link.to_path === path),
        };
    }

    async linkChoices(repoId: string, query: string, fromPath: string): Promise<LinkChoice[]> {
        const paths = this.paths(repoId);
        const wanted = this.fold(query);
        return paths
            .filter(
                (path) => path !== fromPath && this.fold(FakeLinks.title(path)).includes(wanted),
            )
            .slice(0, 20)
            .map((path) => ({
                path,
                title: FakeLinks.title(path),
                insert: `[[${FakeLinks.title(path)}]]`,
                folder: FakeLinks.folder(path),
            }));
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
        const folder = { ...(folders[change.path] ?? { icon: null, color: null }) };
        if (change.kind === "Icon") folder.icon = change.icon;
        else folder.color = change.color;
        if (folder.icon || folder.color) folders[change.path] = folder;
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

    async search(request: SearchRequest): Promise<SearchResponse> {
        const query = this.fold(request.query);
        const hits: SearchHit[] = [];
        for (const repoId of request.repo_ids) {
            for (const [path, file] of this.repo(repoId).files) {
                const hit = query ? this.hit(repoId, path, file.text, query) : null;
                if (hit) hits.push(hit);
            }
        }

        hits.sort((a, b) => Number(b.name_match) - Number(a.name_match) || b.matches - a.matches);
        const matches = hits.reduce((sum, hit) => sum + hit.matches, 0);
        return { hits, matches, notes: hits.filter((hit) => hit.kind === "Note").length };
    }

    async syncNow(repoId: string): Promise<SyncState> {
        if (this.repo(repoId).sync.kind !== "Off") {
            this.setSyncState(repoId, { kind: "Idle", at_ms: this.tick() });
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
        if (answer !== "Later") this.setSyncState(repoId, { kind: "Idle", at_ms: this.tick() });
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
                done ? { kind: "Idle", at_ms: this.tick() } : { ...state, conflicts },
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
                    { path: "Garden/Herbs.md", change: "Modified", from: null },
                    { path: "Kitchen/Jam.md", change: "Renamed", from: "Kitchen/Preserves.md" },
                ],
            },
        ];
    }

    async noteDates(repoId: string, path: string): Promise<NoteDates> {
        const { modified_ms } = this.existing(repoId, path);
        return { created_ms: null, committed: false, updated_ms: modified_ms };
    }

    async restoreVersion(repoId: string, _entryId: string, path: string): Promise<void> {
        this.write(repoId, path, this.existing(repoId, path).text, "Action");
    }

    async listArtifacts(repoId: string): Promise<ArtifactItem[]> {
        return Array.from(this.repo(repoId).files)
            .map(([path, file]) => ({
                path,
                name: path.slice(path.lastIndexOf("/") + 1),
                kind: this.kind(path),
                modified_ms: file.modified_ms,
                preview: this.kind(path) === "Image" ? this.dataUrl(path, file.text) : null,
            }))
            .filter((item) => item.kind !== "Note" && item.kind !== "Other");
    }

    async artifactAccess(repoId: string, path: string): Promise<ArtifactAccess> {
        const url = this.dataUrl(path, this.existing(repoId, path).text);
        return { url, external: this.settings.external_content, restart: false };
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
            look: { folders: {}, pins: [], covers: {} },
            sync: { kind: "Off" },
        };
    }

    private repo(repoId: string): FakeRepo {
        const entry = this.repos.get(repoId);
        if (!entry) throw "there is no such repo";
        return entry;
    }

    /** Tells of a change only when there is one, as the real service does. */
    private changeLook(repoId: string, look: LookData): void {
        const entry = this.repo(repoId);
        const sorted: LookData = {
            folders: this.byPath(look.folders),
            pins: look.pins,
            covers: this.byPath(look.covers),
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
        const { folders, pins, covers } = this.repo(repoId).look;
        const within = (path: string) => this.isWithin(path, from);
        const covered = Object.entries(covers).flat();
        if (![...Object.keys(folders), ...pins, ...covered].some(within)) return;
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
        const file = this.file(text, (files.get(path)?.version ?? 0) + 1);
        files.set(path, file);
        this.events.emitRepoChanged({ repo_id: repoId, paths: [path], source });
        return file;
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
        return path.endsWith(".pdf") ? "Pdf" : "Other";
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

    private hit(repoId: string, path: string, text: string, query: string): SearchHit | null {
        const kind = this.kind(path);
        const title = FakeLinks.title(path);
        const nameMatch = this.fold(title).includes(query);
        const lines = kind === "Note" ? text.split("\n") : [];
        const matches = lines.reduce(
            (sum, line) => sum + this.fold(line).split(query).length - 1,
            0,
        );
        if (!nameMatch && matches === 0) return null;

        const excerpt = lines.find((line) => this.fold(line).includes(query)) ?? "";
        const at = this.fold(excerpt).indexOf(query);
        return {
            repo_id: repoId,
            path,
            title,
            kind,
            name_match: nameMatch,
            matches,
            excerpt,
            at: at < 0 ? null : text.indexOf(excerpt) + at,
            ranges: at < 0 ? [] : [[at, at + query.length]],
        };
    }
}
