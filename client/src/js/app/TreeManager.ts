import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { get, writable, type Readable, type Writable } from "svelte/store";
import type { FlushRegistry } from "../../components/shell/FlushRegistry";
import type { RepoTree } from "../../components/shell/RepoTree";
import type { TreeLine } from "../../components/shell/TreeLine";
import { TabState } from "../../components/shell/TabState";
import type { TreeEntry } from "../bindings";
import type { Api } from "./services/Api";
import { FileOrder } from "./files/FileOrder";
import type { FileOrderChoice } from "./files/FileOrderChoice";
import { FolderCut } from "./files/FolderCut";
import { HiddenFolders } from "./files/HiddenFolders";
import { OtherFiles } from "./files/OtherFiles";
import { TreePicks } from "./files/TreePicks";
import type { ApiEvents } from "./services/ApiEvents";
import { AppStore } from "./services/AppStore";
import type { TabManager } from "./TabManager";

/** The files of each repo that was shown, and which of its folders are open. */
export class TreeManager {
    private static readonly KEY = "tree-open";

    private readonly treeStore: Writable<Record<string, RepoTree>> = writable({});
    private readonly openStore: Writable<Record<string, string[]>> = writable({});
    public readonly trees: Readable<Record<string, RepoTree>> = {
        subscribe: this.treeStore.subscribe,
    };
    public readonly openFolders: Readable<Record<string, string[]>> = {
        subscribe: this.openStore.subscribe,
    };

    // The folders whose files that Folium cannot open show.
    readonly others = new OtherFiles();

    // The hidden folders that show for now.
    readonly hidden = new HiddenFolders();

    readonly picks = new TreePicks();

    // A row that the file list brings into view when it has it, and then sets back to `null`.
    readonly brought: Writable<{ repoId: string; path: string } | null> = writable(null);

    // The file that the file list points at, until another screen is shown.
    private readonly markStore: Writable<{ repoId: string; path: string } | null> = writable(null);
    public readonly marked: Readable<{ repoId: string; path: string } | null> = {
        subscribe: this.markStore.subscribe,
    };
    private unmark: (() => void) | null = null;

    // Told of a rename before the files are read with the new name.
    private readonly renames = new Set<
        (repoId: string, from: string, to: string) => void | (() => void)
    >();

    private readonly reading = new Map<string, Promise<void>>();
    private readonly stale = new Set<string>();
    private restoring: Promise<void> | null = null;
    private writes: Promise<unknown> = Promise.resolve();
    private unlisten: UnlistenFn | null = null;

    constructor(
        private readonly api: Api,
        private readonly events: ApiEvents,
        private readonly tabs: TabManager,
        private readonly flushes: FlushRegistry,
    ) {}

    async start(): Promise<void> {
        this.cleanup();
        this.unlisten = await this.events.onRepoChanged(({ repo_id }) => {
            if (get(this.treeStore)[repo_id]) void this.load(repo_id);
        });
    }

    cleanup(): void {
        this.clearMark();
        this.unlisten?.();
        this.unlisten = null;
    }

    // Reads the tree. A call while a read runs asks for one more read after it.
    load(repoId: string): Promise<void> {
        const running = this.reading.get(repoId);
        if (running) {
            this.stale.add(repoId);
            return running;
        }
        const read = this.read(repoId).finally(() => this.reading.delete(repoId));
        this.reading.set(repoId, read);
        return read;
    }

    toggle(repoId: string, path: string, open?: boolean): void {
        const folders = new Set(get(this.openStore)[repoId]);
        const next = open ?? !folders.has(path);
        if (next === folders.has(path)) return;
        if (next) folders.add(path);
        else folders.delete(path);
        this.keep(repoId, [...folders]);
    }

    mark(repoId: string, path: string): void {
        this.unmark?.();
        const screen = () => {
            const tab = this.tabs.activeTab();
            return `${tab?.id} ${TabState.target(tab)?.path ?? ""}`;
        };
        const at = screen();
        this.markStore.set({ repoId, path });
        this.unmark = this.tabs.state.subscribe(() => {
            if (screen() !== at) this.clearMark();
        });
    }

    clearMark(): void {
        this.unmark?.();
        this.unmark = null;
        this.markStore.set(null);
    }

    // Closes the folder and all below it, for a path that names no folder any more or a new one.
    forget(repoId: string, path: string): void {
        const open = get(this.openStore)[repoId] ?? [];
        const kept = open.filter((folder) => folder !== path && !folder.startsWith(`${path}/`));
        if (kept.length < open.length) this.keep(repoId, kept);
    }

    // Opens every folder above the path. A hidden folder on the way shows.
    expandTo(repoId: string, path: string): void {
        const parts = path.split("/").slice(0, -1);
        parts.forEach((_, at) => this.toggle(repoId, parts.slice(0, at + 1).join("/"), true));
        this.hidden.revealTo(repoId, path);
    }

    // The rows that show: every entry whose folders are all open. A folder counts the notes, the
    // artifacts and the text files below it. A file that Folium cannot open shows only in the
    // folders of `others`, and a folder of `hidden` only when it is in `revealed`. The entries of
    // each folder are in the order of `order`.
    static lines(
        entries: TreeEntry[],
        open: Iterable<string>,
        others: Iterable<string> = [],
        hidden: ReadonlySet<string> = new Set(),
        revealed: ReadonlySet<string> = new Set(),
        order: FileOrderChoice = "name",
    ): TreeLine[] {
        const folders = new Set(open);
        const showing = new Set(others);
        const children = new Map<string, TreeEntry[]>();
        for (const entry of FileOrder.sorted(entries, order)) {
            const parent = FolderCut.parent(entry.path);
            if (entry.kind === "Other" && !showing.has(parent)) continue;
            const list = children.get(parent);
            if (list) list.push(entry);
            else children.set(parent, [entry]);
        }
        const counts = TreeManager.counts(entries);
        const lines: TreeLine[] = [];
        const add = (parent: string, depth: number) => {
            const list = HiddenFolders.arrange(children.get(parent) ?? [], hidden, revealed);
            list.forEach((entry, at) => {
                const isOpen = entry.kind === "Folder" && folders.has(entry.path);
                lines.push({
                    entry:
                        entry.kind === "Folder"
                            ? { ...entry, note_count: counts.get(entry.path) ?? 0 }
                            : entry,
                    depth,
                    open: isOpen,
                    position: at + 1,
                    size: list.length,
                });
                if (isOpen) add(entry.path, depth + 1);
            });
        };
        add("", 0);
        return lines;
    }

    private static counts(entries: TreeEntry[]): Map<string, number> {
        const counts = new Map<string, number>();
        for (const { path, kind } of entries) {
            if (kind !== "Note" && kind !== "Artifact" && kind !== "Text") continue;
            for (let end = path.lastIndexOf("/"); end > 0; end = path.lastIndexOf("/", end - 1)) {
                const folder = path.slice(0, end);
                counts.set(folder, (counts.get(folder) ?? 0) + 1);
            }
        }
        return counts;
    }

    // A listener can give back what to call when the rename has ended, also when it failed.
    onRenamed(
        listen: (repoId: string, from: string, to: string) => void | (() => void),
    ): () => void {
        this.renames.add(listen);
        return () => this.renames.delete(listen);
    }

    // Renames or moves the files, and the tabs and the open folders with them. A tab changes its
    // screen last, when the tree has the new name.
    async relocate(repoId: string, from: string, to: string, unread: string[]): Promise<void> {
        // The new names are open before the files are read with them, which a change that is
        // told during the rename does too.
        const open = get(this.openStore)[repoId] ?? [];
        const added = open
            .filter((path) => path === from || path.startsWith(`${from}/`))
            .map((path) => to + path.slice(from.length))
            .filter((path) => !open.includes(path));
        for (const path of added) this.toggle(repoId, path, true);
        const ends = [...this.renames].map((listen) => listen(repoId, from, to));
        try {
            try {
                await this.flushes.rename(repoId, from, to, () =>
                    this.api.renameEntry(repoId, from, to, unread),
                );
            } catch (error) {
                for (const path of added) this.toggle(repoId, path, false);
                throw error;
            }
            this.others.rename(repoId, from, to);
            this.hidden.rename(repoId, from, to);
            await this.load(repoId);
            await this.tabs.rename(repoId, from, to);
            this.forget(repoId, from);
        } finally {
            for (const end of ends) end?.();
        }
    }

    // Settles when the open folders are in the store.
    async saved(): Promise<void> {
        await this.writes;
        await this.others.saved();
    }

    private async read(repoId: string): Promise<void> {
        await this.restore();
        do {
            this.stale.delete(repoId);
            let tree: RepoTree;
            try {
                const entries = await this.api.listTree(repoId);
                const paths = new Set(entries.map((entry) => entry.path));
                tree = { entries, paths, failed: false };
            } catch (error) {
                tree = { entries: [], paths: new Set(), failed: true };
                await warn("the files of a repo were not read", { repo_id: repoId });
            }
            this.treeStore.update((all) => ({ ...all, [repoId]: tree }));
        } while (this.stale.has(repoId));
    }

    private restore(): Promise<void> {
        this.restoring ??= (async () => {
            // The first rows are drawn in the kept order.
            await FileOrder.kept();
            const store = await AppStore.load();
            const kept = await store.get<Record<string, string[]>>(TreeManager.KEY);
            if (kept) this.openStore.update((all) => ({ ...kept, ...all }));
            await this.others.restore();
        })();
        return this.restoring;
    }

    private keep(repoId: string, folders: string[]): void {
        this.openStore.update((all) => ({ ...all, [repoId]: folders }));
        const all = get(this.openStore);
        this.writes = this.writes.then(async () => {
            try {
                const store = await AppStore.load();
                await store.set(TreeManager.KEY, all);
                await store.save();
            } catch (error) {
                await warn("the open folders were not saved", { error: String(error) });
            }
        });
    }
}
