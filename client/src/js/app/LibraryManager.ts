import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { derived, get, writable, type Readable, type Writable } from "svelte/store";
import { ArtifactSets } from "../../components/library/ArtifactSets";
import type { LibraryEntry } from "../../components/library/LibraryEntry";
import { LibraryFolders } from "../../components/library/LibraryFolders";
import type { LibraryRow } from "../../components/library/LibraryRow";
import type { LibraryView } from "../../components/library/LibraryView";
import type { ArtifactItem, PreviewTaken, SetLook } from "../bindings";
import { PreviewQueue } from "./artifact/PreviewQueue";
import { QuickSearch } from "./search/QuickSearch";
import type { Api } from "./services/Api";

/** The pages, pictures, PDF files and text files of one repo, and which of them show. */
export class LibraryManager {
    private readonly itemStore: Writable<ArtifactItem[]> = writable([]);
    private readonly viewStore: Writable<LibraryView> = writable({
        query: "",
        sort: "changed",
        kind: "all",
        folder: "",
    });
    private readonly setStore: Writable<Record<string, SetLook | undefined>> = writable({});
    private readonly stateStore: Writable<"loading" | "ready" | "failed"> = writable("loading");

    public readonly items: Readable<ArtifactItem[]> = { subscribe: this.itemStore.subscribe };
    public readonly view: Readable<LibraryView> = { subscribe: this.viewStore.subscribe };
    public readonly state: Readable<"loading" | "ready" | "failed"> = {
        subscribe: this.stateStore.subscribe,
    };
    // The list that the order and the folders were made from last. A new picture changes no
    // path and no time, so it does not make them again.
    private arranged: {
        items: ArtifactItem[];
        view: LibraryView;
        sets: Record<string, SetLook | undefined>;
        keys: Set<string> | null;
        entries: LibraryEntry[];
    } | null = null;

    public readonly shown: Readable<LibraryEntry[]>;
    // The folders of the files that the chosen filter is about.
    public readonly rows: Readable<LibraryRow[]> = derived<
        [Readable<ArtifactItem[]>, Readable<LibraryView>],
        LibraryRow[]
    >(
        [this.itemStore, this.viewStore],
        (() => {
            let before: ArtifactItem[] | null = null;
            let code = false;
            return (
                [items, view]: [ArtifactItem[], LibraryView],
                set: (rows: LibraryRow[]) => void,
            ) => {
                const now = view.kind === "Text";
                if (before && now === code && LibraryManager.sameFiles(before, items)) return;
                before = items;
                code = now;
                set(LibraryFolders.rows(LibraryFolders.of(items, view.kind)));
            };
        })(),
        [],
    );

    private readonly previews: PreviewQueue;
    private readonly finder: QuickSearch;
    // Grows with each read of the list, so that an older one cannot replace a newer one.
    private latest = 0;
    // When the file whose picture is being taken had last changed.
    private taking: number | undefined;

    constructor(
        private readonly api: Api,
        private readonly repoId: string,
    ) {
        this.finder = new QuickSearch(api, {
            repo_ids: [repoId],
            folder: null,
            kinds: ["Artifact"],
            fields: ["Title", "Folder"],
            from_path: null,
            limit: 0,
            moving: [],
        });
        // The answer has keys with the notebook; the list knows its files by path.
        const paths = derived(this.finder.keys, (keys) =>
            keys ? new Set([...keys].map((key) => key.slice(key.indexOf("\n") + 1))) : null,
        );
        this.shown = derived(
            [this.itemStore, this.viewStore, this.setStore, paths],
            ([items, view, sets, keys]) => this.arrange(items, view, sets, keys),
        );
        this.previews = new PreviewQueue(
            (path) => {
                this.taking = this.item(path)?.modified_ms;
                return api.artifactPreview(repoId, path).catch((error: unknown) => {
                    // No copy of a large picture can be made.
                    if (this.item(path)?.modified_ms === this.taking) this.drawing(path);
                    throw error;
                });
            },
            (path, preview) => {
                // A picture of a file that changed in the meantime shows what it was.
                const now = this.item(path);
                if (now && now.modified_ms !== this.taking) return false;
                this.picture(path, preview);
                return true;
            },
        );
    }

    async load(): Promise<void> {
        const mine = ++this.latest;
        try {
            const items = await this.api.listArtifacts(this.repoId);
            if (mine !== this.latest) return;
            this.itemStore.update((before) => this.withPictures(items, before));
            this.stateStore.set("ready");
        } catch {
            if (mine !== this.latest) return;
            this.stateStore.set("failed");
            await warn("the artifacts of a repo were not read", { repo_id: this.repoId });
        }
    }

    // For a page or a large picture that is in view and has no picture yet.
    wanted(path: string): void {
        const item = this.item(path);
        if ((item?.kind === "Artifact" || item?.waits) && !item.preview) this.previews.ask(path);
    }

    // For a page whose card left the screen, so that the cards on it do not wait for it.
    unwanted(path: string): void {
        this.previews.drop(path);
    }

    // A picture that was made with no card asking.
    taken(event: PreviewTaken): void {
        if (event.repo_id !== this.repoId) return;
        // A picture of another state of the file is not shown.
        if (this.item(event.path)?.modified_ms !== event.modified_ms) return;
        this.previews.drop(event.path);
        if (event.address === null) this.drawing(event.path);
        else this.picture(event.path, event.address);
    }

    async changed(paths: string[]): Promise<void> {
        if (paths.every((path) => path.endsWith(".md"))) return;
        // The words can find a new file.
        await Promise.all([this.load(), this.finder.again()]);
    }

    search(query: string): Promise<void> {
        this.viewStore.update((view) => ({ ...view, query }));
        return this.finder.ask(query);
    }

    sortBy(sort: LibraryView["sort"]): void {
        this.viewStore.update((view) => ({ ...view, sort }));
    }

    showKind(kind: LibraryView["kind"]): void {
        this.viewStore.update((view) => ({ ...view, kind }));
    }

    // The folders that are marked to show as one artifact.
    showSets(sets: Record<string, SetLook | undefined>): void {
        this.setStore.set(sets);
    }

    // An empty folder is the whole repo.
    showFolder(folder: string): void {
        this.viewStore.update((view) => ({ ...view, folder }));
    }

    cleanup(): void {
        this.previews.close();
        this.finder.cleanup();
    }

    private arrange(
        items: ArtifactItem[],
        view: LibraryView,
        sets: Record<string, SetLook | undefined>,
        keys: Set<string> | null,
    ): LibraryEntry[] {
        const last = this.arranged;
        if (
            last?.view === view &&
            last.sets === sets &&
            last.keys === keys &&
            LibraryManager.sameFiles(last.items, items)
        ) {
            if (last.items !== items) {
                last.entries = LibraryManager.current(last.entries, items);
                last.items = items;
            }
            return last.entries;
        }
        const entries = LibraryFolders.show(items, view, sets, keys);
        this.arranged = { items, view, sets, keys, entries };
        return entries;
    }

    // Whether two lists hold the same files at the same times.
    private static sameFiles(before: ArtifactItem[], now: ArtifactItem[]): boolean {
        return (
            before.length === now.length &&
            before.every(
                (item, at) =>
                    item.path === now[at].path &&
                    item.modified_ms === now[at].modified_ms &&
                    item.kind === now[at].kind,
            )
        );
    }

    // The same entries in the same order, with the files as they are now.
    private static current(entries: LibraryEntry[], items: ArtifactItem[]): LibraryEntry[] {
        const known = new Map(items.map((item) => [item.path, item]));
        const now = (item: ArtifactItem) => known.get(item.path) ?? item;
        return entries.map((entry) => {
            if (!ArtifactSets.isSet(entry)) return now(entry);
            const files = entry.files.map(now);
            const same = files.every((file, at) => file === entry.files[at]);
            return same ? entry : { ...entry, files };
        });
    }

    private picture(path: string, preview: string): void {
        this.itemStore.update((items) =>
            items.map((item) => (item.path === path ? { ...item, preview, waits: false } : item)),
        );
    }

    // A large picture with no copy to wait for shows the drawing.
    private drawing(path: string): void {
        this.itemStore.update((items) =>
            items.map((item) =>
                item.path === path && item.waits ? { ...item, waits: false } : item,
            ),
        );
    }

    private item(path: string): ArtifactItem | undefined {
        return get(this.itemStore).find((entry) => entry.path === path);
    }

    // A new list can be without a picture that is known already. A file that did not change
    // keeps it, so that its card does not fall back to the drawing.
    private withPictures(items: ArtifactItem[], before: ArtifactItem[]): ArtifactItem[] {
        const known = new Map(before.map((item) => [item.path, item]));
        return items.map((item) => {
            const old = known.get(item.path);
            if (item.preview || !old?.preview || old.modified_ms !== item.modified_ms) return item;
            return { ...item, preview: old.preview, waits: false };
        });
    }
}
