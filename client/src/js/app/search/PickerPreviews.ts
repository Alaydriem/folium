import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get, writable, type Readable, type Writable } from "svelte/store";
import type { ArtifactItem } from "../../bindings";
import { PreviewQueue } from "../artifact/PreviewQueue";
import type { Api } from "../services/Api";

/** The pictures of the files that the rows of the picker show, as the library has them. */
export class PickerPreviews {
    private readonly store: Writable<Map<string, ArtifactItem>> = writable(new Map());
    public readonly items: Readable<Map<string, ArtifactItem>> = {
        subscribe: this.store.subscribe,
    };

    private readonly queue: PreviewQueue;
    private read = false;
    // The rows in view, which can be there before the list of files is.
    private readonly seen = new Set<string>();

    constructor(
        private readonly api: Api,
        private readonly repoId: string,
    ) {
        this.queue = new PreviewQueue(
            (path) => api.artifactPreview(repoId, path),
            (path, preview) => {
                const item = get(this.store).get(path);
                if (item) this.put({ ...item, preview, waits: false });
                return true;
            },
        );
    }

    // For a row in view. The list of files is read when the first one asks.
    wanted(path: string): void {
        this.seen.add(path);
        if (!this.read) void this.load();
        this.ask(path);
    }

    private ask(path: string): void {
        const item = get(this.store).get(path);
        if ((item?.kind === "Artifact" || item?.waits) && !item.preview) this.queue.ask(path);
    }

    unwanted(path: string): void {
        this.seen.delete(path);
        this.queue.drop(path);
    }

    cleanup(): void {
        this.queue.close();
    }

    private async load(): Promise<void> {
        this.read = true;
        try {
            const items = await this.api.listArtifacts(this.repoId);
            this.store.set(new Map(items.map((item) => [item.path, item])));
            this.seen.forEach((path) => this.ask(path));
        } catch {
            // The rows keep their stand-ins.
            await warn("the artifacts of a repo were not read", { repo_id: this.repoId });
        }
    }

    private put(item: ArtifactItem): void {
        this.store.update((items) => new Map(items).set(item.path, item));
    }
}
