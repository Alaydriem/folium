import { derived, get, writable, type Readable, type Writable } from "svelte/store";
import { LibraryFolders } from "../../components/library/LibraryFolders";
import type { LibraryEntry } from "../../components/library/LibraryEntry";
import type { LibraryRow } from "../../components/library/LibraryRow";
import type { LibraryView } from "../../components/library/LibraryView";
import type { ArtifactItem, PreviewTaken, Repo, SetLook } from "../bindings";
import type { Held } from "./Held";
import type { LibraryManager } from "./LibraryManager";
import type { ShelfEntry } from "./ShelfEntry";

/**
 * The files of several notebooks as one list. Each shown notebook has its own list, and the
 * notebooks in view are sorted together.
 */
export class LibraryShelf {
    private static readonly NO_SETS: Record<string, SetLook | undefined> = {};

    private readonly held = new Map<string, Held>();
    // Grows with each change of a list, so that the stores below are made again.
    private readonly changes: Writable<number> = writable(0);
    private readonly viewStore: Writable<LibraryView> = writable({
        query: "",
        sort: "changed",
        kind: "all",
        folder: "",
    });
    private readonly sets = new Map<string, Record<string, SetLook | undefined>>();
    private readonly wrapped = new WeakMap<LibraryEntry, ShelfEntry>();
    // The notebook of the chosen folder.
    private folderRepo: string | null = null;
    private inView: Repo[] = [];
    // While several lists take one change, they are put together once, at the end.
    private busy = false;
    private stops: (() => void)[] = [];

    public readonly view: Readable<LibraryView> = { subscribe: this.viewStore.subscribe };
    public readonly shown: Readable<ShelfEntry[]>;
    public readonly state: Readable<"loading" | "ready" | "failed">;
    // The notebooks in view whose files could not be read.
    public readonly failed: Readable<Repo[]>;
    // The files of each notebook, without the filters and without text files.
    public readonly counts: Readable<Record<string, number>>;
    // The folders of the one notebook in view. Empty with several.
    public readonly rows: Readable<LibraryRow[]>;
    // Whether a notebook in view has a file for the chosen filter to choose from.
    public readonly any: Readable<boolean>;
    // Whether a notebook in view has a code file.
    public readonly code: Readable<boolean>;

    constructor(
        repos: Readable<Repo[]>,
        chosen: Readable<Repo[]>,
        private readonly make: (repoId: string) => LibraryManager,
    ) {
        this.stops = [
            repos.subscribe((list) => this.hold(list)),
            chosen.subscribe((list) => this.look(list)),
        ];
        const parts = derived([this.changes, this.viewStore], () => this.inView);
        this.shown = derived(parts, () => this.merged());
        this.failed = derived(parts, ($inView) =>
            $inView.filter((repo) => repo.missing || this.held.get(repo.id)?.state === "failed"),
        );
        this.state = derived(parts, ($inView) => this.stateOf($inView));
        this.any = derived(parts, ($inView) => {
            const code = get(this.viewStore).kind === "Text";
            return $inView.some((repo) =>
                this.held.get(repo.id)?.items.some((item) => code || item.kind !== "Text"),
            );
        });
        this.code = derived(parts, ($inView) =>
            $inView.some((repo) =>
                this.held.get(repo.id)?.items.some((item) => LibraryFolders.isCode(item)),
            ),
        );
        this.rows = derived(parts, ($inView) =>
            $inView.length === 1 ? (this.held.get($inView[0].id)?.rows ?? []) : [],
        );
        this.counts = derived(this.changes, () =>
            Object.fromEntries(
                [...this.held]
                    .filter(([, one]) => one.state === "ready")
                    .map(([id, one]) => [id, LibraryFolders.of(one.items, "all").length]),
            ),
        );
    }

    // Reads again what could not be read.
    async retry(): Promise<void> {
        const again = [...this.held.values()].filter((one) => one.state === "failed");
        await Promise.all(again.map((one) => one.manager.load()));
    }

    async changed(repoId: string, paths: string[]): Promise<void> {
        await this.held.get(repoId)?.manager.changed(paths);
    }

    taken(event: PreviewTaken): void {
        this.held.get(event.repo_id)?.manager.taken(event);
    }

    wanted(repoId: string, path: string): void {
        this.held.get(repoId)?.manager.wanted(path);
    }

    unwanted(repoId: string, path: string): void {
        this.held.get(repoId)?.manager.unwanted(path);
    }

    search(query: string): void {
        this.apply({ query });
    }

    sortBy(sort: LibraryView["sort"]): void {
        this.apply({ sort });
    }

    // A chosen folder with no file of the new kind is left, so that the list is not empty.
    showKind(kind: LibraryView["kind"]): void {
        const { folder } = get(this.viewStore);
        const one = this.folderRepo ? this.held.get(this.folderRepo) : undefined;
        const empty = one?.state === "ready" && !LibraryFolders.holds(one.items, folder, kind);
        this.apply(folder && empty ? { kind, folder: "" } : { kind });
        if (folder && empty) this.folderRepo = null;
    }

    // A folder is of one notebook: the one that is named, else the one in view.
    showFolder(folder: string, repoId = this.inView[0]?.id): void {
        this.folderRepo = folder ? (repoId ?? null) : null;
        this.apply({ folder });
    }

    showSets(repoId: string, sets: Record<string, SetLook | undefined> | undefined): void {
        const next = sets ?? LibraryShelf.NO_SETS;
        if (this.sets.get(repoId) === next) return;
        this.sets.set(repoId, next);
        this.held.get(repoId)?.manager.showSets(next);
    }

    cleanup(): void {
        this.stops.forEach((stop) => stop());
        this.stops = [];
        for (const id of [...this.held.keys()]) this.drop(id);
    }

    private hold(repos: Repo[]): void {
        const readable = repos.filter((repo) => !repo.missing).map((repo) => repo.id);
        this.together(() => {
            for (const id of [...this.held.keys()]) {
                if (!readable.includes(id)) this.drop(id);
            }
            for (const id of readable) {
                if (!this.held.has(id)) this.add(id);
            }
        });
    }

    private look(chosen: Repo[]): void {
        this.inView = chosen;
        // With nothing in view yet, the list of notebooks is not read, so the folder waits.
        const other =
            chosen.length > 1 || (chosen.length === 1 && chosen[0].id !== this.folderRepo);
        if (this.folderRepo && other) this.showFolder("");
        else this.publish();
    }

    private add(repoId: string): void {
        const manager = this.make(repoId);
        const one: Held = {
            manager,
            entries: [],
            items: [],
            rows: [],
            state: "loading",
            stops: [],
        };
        this.held.set(repoId, one);
        const view = get(this.viewStore);
        manager.search(view.query);
        manager.sortBy(view.sort);
        manager.showKind(view.kind);
        if (repoId === this.folderRepo) manager.showFolder(view.folder);
        manager.showSets(this.sets.get(repoId) ?? LibraryShelf.NO_SETS);
        const keep = <K extends "entries" | "items" | "rows" | "state">(
            name: K,
            value: Held[K],
        ) => {
            // A new picture of a file changes no name, so it does not sort the list twice.
            const same =
                name === "items" && LibraryShelf.sameNames(one.items, value as ArtifactItem[]);
            one[name] = value;
            if (!same) this.publish();
        };
        one.stops = [
            manager.shown.subscribe((value) => keep("entries", value)),
            manager.items.subscribe((value) => keep("items", value)),
            manager.rows.subscribe((value) => keep("rows", value)),
            manager.state.subscribe((value) => keep("state", value)),
        ];
        void manager.load();
    }

    private static sameNames(before: ArtifactItem[], now: ArtifactItem[]): boolean {
        return (
            before.length === now.length &&
            before.every((item, at) => item.path === now[at].path && item.kind === now[at].kind)
        );
    }

    private drop(repoId: string): void {
        const one = this.held.get(repoId);
        if (!one) return;
        this.held.delete(repoId);
        one.stops.forEach((stop) => stop());
        one.manager.cleanup();
    }

    private apply(change: Partial<LibraryView>): void {
        const view = { ...get(this.viewStore), ...change };
        this.together(() => {
            for (const [id, { manager }] of this.held) {
                if ("query" in change) manager.search(view.query);
                if ("sort" in change) manager.sortBy(view.sort);
                if ("kind" in change) manager.showKind(view.kind);
                if ("folder" in change) {
                    manager.showFolder(id === this.folderRepo ? view.folder : "");
                }
            }
        });
        this.viewStore.set(view);
    }

    private together(change: () => void): void {
        this.busy = true;
        try {
            change();
        } finally {
            this.busy = false;
        }
        this.publish();
    }

    private publish(): void {
        if (!this.busy) this.changes.update((count) => count + 1);
    }

    private stateOf(inView: Repo[]): "loading" | "ready" | "failed" {
        const states = inView.map((repo) =>
            repo.missing ? "failed" : (this.held.get(repo.id)?.state ?? "loading"),
        );
        if (states.length > 0 && states.every((state) => state === "failed")) return "failed";
        // One list that is read shows before the others are.
        if (inView.some((repo) => this.held.get(repo.id)?.entries.length)) return "ready";
        return states.length === 0 || states.includes("loading") ? "loading" : "ready";
    }

    private merged(): ShelfEntry[] {
        const all = this.inView.flatMap((repo) =>
            (this.held.get(repo.id)?.entries ?? []).map((entry) => this.wrap(repo.id, entry)),
        );
        // One list is in order already.
        if (this.inView.length < 2) return all;
        const { sort } = get(this.viewStore);
        return all.sort(({ entry: a }, { entry: b }) =>
            sort === "changed"
                ? b.modified_ms - a.modified_ms || LibraryFolders.compare(a.path, b.path)
                : LibraryFolders.compare(a.name, b.name),
        );
    }

    // The same file gives the same card, so that nothing on it is made again.
    private wrap(repoId: string, entry: LibraryEntry): ShelfEntry {
        let card = this.wrapped.get(entry);
        if (!card) {
            card = { key: `${repoId}\n${entry.path}`, repoId, entry };
            this.wrapped.set(entry, card);
        }
        return card;
    }
}
