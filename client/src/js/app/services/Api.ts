import { invoke } from "@tauri-apps/api/core";
import type {
    AddRepo,
    AppSettings,
    ArtifactAccess,
    ArtifactItem,
    Attachment,
    ConflictAnswer,
    DeletionAnswer,
    Document,
    FolderLookChange,
    GitIdentity,
    GraphData,
    GraphLayout,
    GraphLayoutChange,
    HiddenGroup,
    HistoryEntry,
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
    SearchRequest,
    SearchResponse,
    SyncState,
    SyncTrouble,
    TrashItem,
    TreeEntry,
} from "../../bindings";
import { Base64 } from "../utils/Base64";

/**
 * The one way from the page to Rust. Paths are relative to the repo root; a folder of `null` is
 * the root itself.
 */
export class Api {
    listRepos(): Promise<Repo[]> {
        return invoke("list_repos");
    }

    addRepo(request: AddRepo): Promise<Repo> {
        return invoke("add_repo", { request });
    }

    /** Whether sync can be on for this folder: it has a remote and a branch. */
    folderSyncs(root: string): Promise<boolean> {
        return invoke("folder_syncs", { root });
    }

    /** The call of `addRepo` that made this id then fails and leaves no folder. */
    cancelClone(cloneId: string): Promise<void> {
        return invoke("cancel_clone", { clone_id: cloneId });
    }

    /** Forgets the repo. It deletes no file. */
    removeRepo(repoId: string): Promise<void> {
        return invoke("remove_repo", { repo_id: repoId });
    }

    updateRepo(repoId: string, name: string, settings: RepoSettings): Promise<Repo> {
        return invoke("update_repo", { repo_id: repoId, name, settings });
    }

    /** `null` removes the token. No call gives it back. */
    setRepoToken(repoId: string, token: string | null): Promise<void> {
        return invoke("set_repo_token", { repo_id: repoId, token });
    }

    /** The address that the repo syncs with, without a login. `null` without a remote. */
    repoAddress(repoId: string): Promise<string | null> {
        return invoke("repo_address", { repo_id: repoId });
    }

    /** True when the address needs a token that is not there. */
    setRepoAddress(repoId: string, address: string): Promise<boolean> {
        return invoke("set_repo_address", { repo_id: repoId, address });
    }

    getAppSettings(): Promise<AppSettings> {
        return invoke("get_app_settings");
    }

    setAppSettings(settings: AppSettings): Promise<AppSettings> {
        return invoke("set_app_settings", { settings });
    }

    /** What the git settings of the system hold. A phone has none. */
    gitIdentity(): Promise<GitIdentity> {
        return invoke("git_identity");
    }

    listTree(repoId: string): Promise<TreeEntry[]> {
        return invoke("list_tree", { repo_id: repoId });
    }

    openDocument(repoId: string, path: string): Promise<Document> {
        return invoke("open_document", { repo_id: repoId, path });
    }

    saveDocument(repoId: string, request: SaveRequest): Promise<SaveOutcome> {
        return invoke("save_document", { repo_id: repoId, request });
    }

    mergeDocument(repoId: string, request: MergeRequest): Promise<MergeOutcome> {
        return invoke("merge_document", { repo_id: repoId, request });
    }

    createNote(repoId: string, folder: string | null, name: string): Promise<Document> {
        return invoke("create_note", { repo_id: repoId, folder, name });
    }

    /** Gives the path of the new folder. */
    createFolder(repoId: string, folder: string | null, name: string): Promise<string> {
        return invoke("create_folder", { repo_id: repoId, folder, name });
    }

    /** A folder from outside: a name that some system cannot make is changed. Gives its path. */
    addFolder(repoId: string, folder: string | null, name: string): Promise<string> {
        return invoke("add_folder", { repo_id: repoId, folder, name });
    }

    createIdea(repoId: string, text: string): Promise<Document> {
        return invoke("create_idea", { repo_id: repoId, text });
    }

    addAttachment(
        repoId: string,
        notePath: string,
        name: string,
        bytes: Uint8Array,
    ): Promise<Attachment> {
        return invoke("add_attachment", {
            repo_id: repoId,
            note_path: notePath,
            name,
            data_base64: Base64.encode(bytes),
        });
    }

    /** `within` names folders below `folder`, which are made. Gives the path of the new file. */
    addFile(
        repoId: string,
        folder: string | null,
        within: string[],
        name: string,
        bytes: Uint8Array,
    ): Promise<string> {
        const request = { folder, within, name, data_base64: Base64.encode(bytes) };
        return invoke("add_file", { repo_id: repoId, request });
    }

    renamePreview(repoId: string, from: string, to: string): Promise<RenamePreview> {
        return invoke("rename_preview", { repo_id: repoId, from, to });
    }

    /** Also moves. It changes the link text in the notes that link to the entry. */
    renameEntry(
        repoId: string,
        from: string,
        to: string,
        acceptedUnread: string[] = [],
    ): Promise<RenamePreview> {
        return invoke("rename_entry", {
            repo_id: repoId,
            from,
            to,
            accepted_unread: acceptedUnread,
        });
    }

    /** Gives the path of the copy. */
    duplicateEntry(repoId: string, path: string): Promise<string> {
        return invoke("duplicate_entry", { repo_id: repoId, path });
    }

    deleteEntry(repoId: string, path: string): Promise<TrashItem> {
        return invoke("delete_entry", { repo_id: repoId, path });
    }

    listTrash(repoId: string): Promise<TrashItem[]> {
        return invoke("list_trash", { repo_id: repoId });
    }

    /** Gives the path of the restored entry. */
    restoreTrash(repoId: string, id: string): Promise<string> {
        return invoke("restore_trash", { repo_id: repoId, id });
    }

    /** A path of `null` shows the repo folder. */
    revealEntry(repoId: string, path: string | null): Promise<void> {
        return invoke("reveal_entry", { repo_id: repoId, path });
    }

    openExternal(repoId: string, path: string): Promise<void> {
        return invoke("open_external", { repo_id: repoId, path });
    }

    noteLinks(repoId: string, path: string): Promise<NoteLinks> {
        return invoke("note_links", { repo_id: repoId, path });
    }

    linkChoices(repoId: string, query: string, fromPath: string): Promise<LinkChoice[]> {
        return invoke("link_choices", { repo_id: repoId, query, from_path: fromPath });
    }

    resolveLink(repoId: string, raw: string, fromPath: string): Promise<ResolvedLink> {
        return invoke("resolve_link", { repo_id: repoId, raw, from_path: fromPath });
    }

    /** The shortest link, with its brackets, that opens `toPath` and no other file. */
    linkTo(repoId: string, fromPath: string, toPath: string): Promise<string> {
        return invoke("link_to", { repo_id: repoId, from_path: fromPath, to_path: toPath });
    }

    /** Adds a link to `target` at the end of the note at `path`. */
    appendLink(repoId: string, path: string, target: string): Promise<Document> {
        return invoke("append_link", { repo_id: repoId, path, target });
    }

    getGraph(repoId: string): Promise<GraphData> {
        return invoke("get_graph", { repo_id: repoId });
    }

    getGraphLayout(repoId: string): Promise<GraphLayout> {
        return invoke("get_graph_layout", { repo_id: repoId });
    }

    setGraphLayout(repoId: string, change: GraphLayoutChange): Promise<void> {
        return invoke("set_graph_layout", { repo_id: repoId, change });
    }

    getLook(repoId: string): Promise<LookData> {
        return invoke("look_get", { repo_id: repoId });
    }

    /** Sets the icon or the color of a folder. `null` clears that value. */
    setFolderLook(repoId: string, change: FolderLookChange): Promise<void> {
        return invoke("look_set_folder", { repo_id: repoId, change });
    }

    setPin(repoId: string, path: string, pinned: boolean): Promise<void> {
        return invoke("look_set_pin", { repo_id: repoId, path, pinned });
    }

    /** `cover` is the path of a picture. `null` takes the cover away. */
    setCover(repoId: string, path: string, cover: string | null): Promise<void> {
        return invoke("look_set_cover", { repo_id: repoId, path, cover });
    }

    search(request: SearchRequest): Promise<SearchResponse> {
        return invoke("search", { request });
    }

    syncNow(repoId: string): Promise<SyncState> {
        return invoke("sync_now", { repo_id: repoId });
    }

    getSyncState(repoId: string): Promise<SyncState> {
        return invoke("get_sync_state", { repo_id: repoId });
    }

    getSyncTrouble(repoId: string): Promise<SyncTrouble | null> {
        return invoke("get_sync_trouble", { repo_id: repoId });
    }

    /** The repo of the notice that the person tapped, one time for each tap. */
    takeOpenSync(): Promise<string | null> {
        return invoke("take_open_sync");
    }

    /** The system asks the person to allow notifications. */
    askNotices(): Promise<void> {
        return invoke("ask_notices");
    }

    answerDeletions(repoId: string, answer: DeletionAnswer): Promise<SyncState> {
        return invoke("answer_deletions", { repo_id: repoId, answer });
    }

    answerConflict(repoId: string, path: string, answer: ConflictAnswer): Promise<SyncState> {
        return invoke("answer_conflict", { repo_id: repoId, path, answer });
    }

    listHidden(repoId: string): Promise<HiddenGroup[]> {
        return invoke("list_hidden", { repo_id: repoId });
    }

    keepHidden(repoId: string, folder: string | null): Promise<void> {
        return invoke("keep_hidden", { repo_id: repoId, folder });
    }

    syncHistory(repoId: string): Promise<HistoryEntry[]> {
        return invoke("sync_history", { repo_id: repoId });
    }

    /** When the note was made and last changed, as git and the disk know it. */
    noteDates(repoId: string, path: string): Promise<NoteDates> {
        return invoke("note_dates", { repo_id: repoId, path });
    }

    restoreVersion(repoId: string, entryId: string, path: string): Promise<void> {
        return invoke("restore_version", { repo_id: repoId, entry_id: entryId, path });
    }

    listArtifacts(repoId: string): Promise<ArtifactItem[]> {
        return invoke("list_artifacts", { repo_id: repoId });
    }

    artifactAccess(repoId: string, path: string): Promise<ArtifactAccess> {
        return invoke("artifact_access", { repo_id: repoId, path });
    }

    /**
     * The address of the picture of a page, which is taken now when none is kept. `null` when no
     * picture can be made.
     */
    artifactPreview(repoId: string, path: string): Promise<string | null> {
        return invoke("artifact_preview", { repo_id: repoId, path });
    }

    /** Whether the window must be made again to follow the external content setting. */
    restartNeeded(): Promise<boolean> {
        return invoke("restart_needed");
    }

    artifactStorageGet(repoId: string, path: string, key: string): Promise<string | null> {
        return invoke("artifact_storage_get", { repo_id: repoId, path, key });
    }

    /** A value of `null` removes the key. */
    artifactStorageSet(
        repoId: string,
        path: string,
        key: string,
        value: string | null,
    ): Promise<void> {
        return invoke("artifact_storage_set", { repo_id: repoId, path, key, value });
    }

    /** Gives the image as a `data:` URL. */
    loadRemoteImage(url: string): Promise<string> {
        return invoke("load_remote_image", { url });
    }

    artifactStorageAll(repoId: string, path: string): Promise<Record<string, string>> {
        return invoke("artifact_storage_all", { repo_id: repoId, path });
    }

    artifactStorageClear(repoId: string, path: string): Promise<void> {
        return invoke("artifact_storage_clear", { repo_id: repoId, path });
    }

    /** The address at which the page can show an image of the repo. */
    fileUrl(repoId: string, path: string): Promise<string> {
        return invoke("file_url", { repo_id: repoId, path });
    }
}
