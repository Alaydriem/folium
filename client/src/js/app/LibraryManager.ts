import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { derived, get, writable, type Readable, type Writable } from "svelte/store";
import { LibraryFolders } from "../../components/library/LibraryFolders";
import type { LibraryRow } from "../../components/library/LibraryRow";
import type { LibraryView } from "../../components/library/LibraryView";
import type { ArtifactItem } from "../bindings";
import { PreviewQueue } from "./artifact/PreviewQueue";
import type { Api } from "./services/Api";

/** The pages, pictures and PDF files of one repo, and which of them show. */
export class LibraryManager {
    private readonly itemStore: Writable<ArtifactItem[]> = writable([]);
    private readonly viewStore: Writable<LibraryView> = writable({
        query: "",
        sort: "changed",
        kind: "all",
        folder: "",
    });
    private readonly stateStore: Writable<"loading" | "ready" | "failed"> = writable("loading");

    public readonly view: Readable<LibraryView> = { subscribe: this.viewStore.subscribe };
    public readonly state: Readable<"loading" | "ready" | "failed"> = {
        subscribe: this.stateStore.subscribe,
    };
    public readonly shown: Readable<ArtifactItem[]> = derived(
        [this.itemStore, this.viewStore],
        ([items, view]) => LibraryFolders.show(items, view),
    );
    public readonly rows: Readable<LibraryRow[]> = derived(this.itemStore, (items) =>
        LibraryFolders.rows(items),
    );

    private readonly previews: PreviewQueue;

    constructor(
        private readonly api: Api,
        private readonly repoId: string,
    ) {
        this.previews = new PreviewQueue(
            (path) => api.artifactPreview(repoId, path),
            (path, preview) =>
                this.itemStore.update((items) =>
                    items.map((item) => (item.path === path ? { ...item, preview } : item)),
                ),
        );
    }

    async load(): Promise<void> {
        try {
            this.itemStore.set(await this.api.listArtifacts(this.repoId));
            this.stateStore.set("ready");
        } catch {
            this.stateStore.set("failed");
            await warn("the artifacts of a repo were not read", { repo_id: this.repoId });
        }
    }

    // For a page that is in view and has no picture yet.
    wanted(path: string): void {
        const item = get(this.itemStore).find((entry) => entry.path === path);
        if (item?.kind === "Artifact" && !item.preview) this.previews.ask(path);
    }

    async changed(paths: string[]): Promise<void> {
        if (paths.some((path) => !path.endsWith(".md"))) await this.load();
    }

    search(query: string): void {
        this.viewStore.update((view) => ({ ...view, query }));
    }

    sortBy(sort: LibraryView["sort"]): void {
        this.viewStore.update((view) => ({ ...view, sort }));
    }

    showKind(kind: LibraryView["kind"]): void {
        this.viewStore.update((view) => ({ ...view, kind }));
    }

    // An empty folder is the whole repo.
    showFolder(folder: string): void {
        this.viewStore.update((view) => ({ ...view, folder }));
    }

    cleanup(): void {
        this.previews.close();
    }
}
