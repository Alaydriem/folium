import { invoke } from "@tauri-apps/api/core";
import type {
    AddRepo,
    AppSettings,
    ArtifactAccess,
    ArtifactItem,
    Attachment,
    BroughtBack,
    ConflictAnswer,
    ConnectSync,
    DeletionAnswer,
    Document,
    FolderCheck,
    FolderLookChange,
    GitIdentity,
    GraphData,
    GraphLayout,
    GraphLayoutChange,
    HiddenGroup,
    HistoryChange,
    HistoryEntry,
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
    SearchRequest,
    SearchResponse,
    SetupOutcome,
    SyncState,
    SyncTrouble,
    TrashItem,
    TreeEntry,
    WaitingRepo,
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

    /** The repos of the backup that are not downloaded on this phone yet. */
    listWaitingRepos(): Promise<WaitingRepo[]> {
        return invoke("list_waiting_repos");
    }

    /** Takes a repo out of the waiting list. Nothing on a server changes. */
    removeWaitingRepo(id: string): Promise<void> {
        return invoke("remove_waiting_repo", { id });
    }

    /** What a folder is, before it joins the list. */
    lookAtFolder(root: string): Promise<FolderCheck> {
        return invoke("look_at_folder", { root });
    }

    /** The folder that a new notebook of this name gets. `null` for a parent: Documents. */
    notebookPlace(name: string, parent: string | null): Promise<NotebookPlace> {
        return invoke("notebook_place", { name, parent });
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

    /**
     * Gives a notebook that is only on this device an address and a token, and sends it. Each
     * step comes as a `SyncSetup` event. It fails with words when a setup of this notebook runs
     * already, when it has an address, or when sync is off on this device.
     */
    connectSync(request: ConnectSync): Promise<SetupOutcome> {
        return invoke("connect_sync", { request });
    }

    /** The call of `connectSync` for this notebook then ends with `Stopped`. */
    cancelConnect(repoId: string): Promise<void> {
        return invoke("cancel_connect", { repo_id: repoId });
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

    // With a folder, the notes of that folder and below it.
    countNotes(repoId: string, folder?: string): Promise<number> {
        return invoke("count_notes", { repo_id: repoId, folder: folder ?? null });
    }

    openDocument(repoId: string, path: string): Promise<Document> {
        return invoke("open_document", { repo_id: repoId, path });
    }

    /** The first lines of a text file. `null` for a file that is not text. */
    textHead(repoId: string, path: string): Promise<string | null> {
        return invoke("text_head", { repo_id: repoId, path });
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

    /** Asks the person for a program and gives it the file. */
    openWith(repoId: string, path: string): Promise<OpenWithOutcome> {
        return invoke("open_with", { repo_id: repoId, path });
    }

    noteLinks(repoId: string, path: string): Promise<NoteLinks> {
        return invoke("note_links", { repo_id: repoId, path });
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

    /** A marked folder is a set: the library shows it as one artifact. */
    markSet(repoId: string, path: string, marked: boolean): Promise<void> {
        return invoke("look_mark_set", { repo_id: repoId, path, marked });
    }

    /** `cover` is a file below the folder of the set. `null` takes the cover away. */
    chooseSetCover(repoId: string, path: string, cover: string | null): Promise<void> {
        return invoke("look_choose_set_cover", { repo_id: repoId, path, cover });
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

    /** The link from another app that waits for the page, one time for each link. */
    takeOpenLink(): Promise<LinkAnswer | null> {
        return invoke("take_open_link");
    }

    /** The files of the system that wait for the page, one time for each. */
    takeOpenFiles(): Promise<OpenedFile[]> {
        return invoke("take_open_files");
    }

    /** Starts or ends the watch of a file that is in no notebook. */
    watchOutside(repoId: string, path: string, on: boolean): Promise<void> {
        return invoke("watch_outside", { repo_id: repoId, path, on });
    }

    /** Where a file that is in no notebook lies, and whether it is there. */
    outsideFile(repoId: string, path: string): Promise<OutsideInfo> {
        return invoke("outside_file", { repo_id: repoId, path });
    }

    /** Opens the page of the system for default apps. It fails where there is no such page. */
    chooseMarkdownApp(): Promise<void> {
        return invoke("choose_markdown_app");
    }

    findLink(link: string): Promise<LinkAnswer> {
        return invoke("find_link", { link });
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

    /**
     * What one sync did to a file. `entryId` and `path` are those of the history. `before` is the
     * version that `bringBackVersion` takes.
     */
    historyChange(repoId: string, entryId: string, path: string): Promise<HistoryChange> {
        return invoke("history_change", { repo_id: repoId, entry_id: entryId, path });
    }

    /** When the note was made and last changed, as git and the disk know it. */
    noteDates(repoId: string, path: string): Promise<NoteDates> {
        return invoke("note_dates", { repo_id: repoId, path });
    }

    /** The newest `limit` versions of a note, also under its earlier names. */
    noteVersions(repoId: string, path: string, limit: number): Promise<NoteVersions> {
        return invoke("note_versions", { repo_id: repoId, path, limit });
    }

    /**
     * The text of one version with its marks. `id` and `path` are those of the list; with no `id`
     * it is the text on disk against the newest version. With the `since` of a row, the marks
     * show all that changed from that version on.
     */
    noteVersion(
        repoId: string,
        path: string,
        id: string | null,
        since: VersionPlace | null,
    ): Promise<VersionText> {
        return invoke("note_version", { repo_id: repoId, path, id, since });
    }

    /**
     * Writes a version as the note. `id` and `versionPath` are those of the list. The text that
     * was replaced is in the trash.
     */
    bringBackVersion(
        repoId: string,
        path: string,
        id: string,
        versionPath: string,
    ): Promise<BroughtBack> {
        return invoke("bring_back_version", {
            repo_id: repoId,
            path,
            id,
            version_path: versionPath,
        });
    }

    /** `false` when the note changed since it was brought back. Nothing changes then. */
    undoBringBack(
        repoId: string,
        path: string,
        id: string,
        versionPath: string,
        trashId: string,
    ): Promise<boolean> {
        return invoke("undo_bring_back", {
            repo_id: repoId,
            path,
            id,
            version_path: versionPath,
            trash_id: trashId,
        });
    }

    restoreVersion(repoId: string, entryId: string, path: string): Promise<void> {
        return invoke("restore_version", { repo_id: repoId, entry_id: entryId, path });
    }

    /** The person left a note that they changed, so its version is made at once. */
    noteLeft(repoId: string): Promise<void> {
        return invoke("note_left", { repo_id: repoId });
    }

    /** The change of a note by another program since it was last read, or `null`. */
    noteOpened(repoId: string, path: string): Promise<NoteChange | null> {
        return invoke("note_opened", { repo_id: repoId, path });
    }

    /** The note was read as it is now. */
    noteRead(repoId: string, path: string): Promise<void> {
        return invoke("note_read", { repo_id: repoId, path });
    }

    /** The note on disk with the marks of what changed since it was last read. */
    noteChangeText(repoId: string, path: string): Promise<VersionText> {
        return invoke("note_change_text", { repo_id: repoId, path });
    }

    /**
     * Writes the text that was last read as the note. The text that was replaced is in the trash.
     * It rejects for a note with no change.
     */
    bringBackReadText(repoId: string, path: string): Promise<OldTextBack> {
        return invoke("bring_back_read_text", { repo_id: repoId, path });
    }

    /** `false` when the note changed since it was brought back. Nothing changes then. */
    undoReadText(repoId: string, path: string, version: string, trashId: string): Promise<boolean> {
        return invoke("undo_read_text", { repo_id: repoId, path, version, trash_id: trashId });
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

    /** As `artifactAccess`, for a page of a notebook as one sync holds it. */
    pastPage(repoId: string, place: VersionPlace): Promise<ArtifactAccess> {
        return invoke("past_page", { repo_id: repoId, place });
    }

    /** The address of the picture of such a page. `null` when no picture can be made. */
    pastPicture(repoId: string, place: VersionPlace): Promise<string | null> {
        return invoke("past_picture", { repo_id: repoId, place });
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
    loadRemoteImage(repoId: string, url: string): Promise<string> {
        return invoke("load_remote_image", { repo_id: repoId, url });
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

    /** Changes the invite code into a key, which stays with Rust. */
    joinRelay(address: string, code: string): Promise<void> {
        return invoke("join_relay", { address, code });
    }

    /** False when the server could not be told, so it still knows this device. */
    leaveRelay(): Promise<boolean> {
        return invoke("leave_relay");
    }

    relayState(): Promise<RelayStatus> {
        return invoke("relay_state");
    }

    /** A code for one more device. */
    relayDeviceCode(): Promise<string> {
        return invoke("relay_device_code");
    }

    /** Whether closing the window hides it and Folium goes on. */
    windowStays(): Promise<boolean> {
        return invoke("window_stays");
    }

    hideWindow(): Promise<void> {
        return invoke("hide_window");
    }

    /** Also from minimized, with the focus. */
    showWindow(): Promise<void> {
        return invoke("show_window");
    }

    quitApp(): Promise<void> {
        return invoke("quit_app");
    }

    /** The page got this Quit and takes care of it. */
    quitTaken(number: number): Promise<void> {
        return invoke("quit_taken", { number });
    }

    /** What could be saved before the end of the session is saved. */
    savedForEnd(round: number): Promise<void> {
        return invoke("saved_for_end", { round });
    }

    /** Ends Folium and starts it again. */
    restartApp(): Promise<void> {
        return invoke("restart_app");
    }

    /** An error that nothing caught in the page, for the crash reports. */
    reportPageFault(fault: PageFault): Promise<void> {
        return invoke("report_page_fault", { fault });
    }

    /** The random ID that the reports of this device carry. */
    installationId(): Promise<string> {
        return invoke("installation_id");
    }

    renewInstallationId(): Promise<string> {
        return invoke("renew_installation_id");
    }

    /** From here on the page takes Quit. */
    listensForQuit(): Promise<void> {
        return invoke("listens_for_quit");
    }
}
