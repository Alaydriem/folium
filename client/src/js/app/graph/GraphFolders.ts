import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get, type Readable } from "svelte/store";
import type { TreeEntry } from "../../bindings";
import type { Api } from "../services/Api";
import type { ApiEvents } from "../services/ApiEvents";
import { GraphScene } from "./GraphScene";

/** Which folders of the open repos the map has, for the menu of a folder. */
export class GraphFolders {
    #leftOut = new Map<string, string[]>();
    #stops: (() => void)[] = [];

    constructor(
        private readonly api: Api,
        private readonly events: ApiEvents,
        // The files of the repos that are open.
        private readonly trees: Readable<Record<string, { entries: TreeEntry[] }>>,
    ) {}

    async start(): Promise<void> {
        this.cleanup();
        const unlisten = await this.events.onRepoChanged(({ repo_id }) => {
            if (this.#leftOut.has(repo_id)) void this.load(repo_id);
        });
        const unsubscribe = this.trees.subscribe((trees) => {
            for (const repoId of Object.keys(trees)) {
                if (!this.#leftOut.has(repoId)) void this.load(repoId);
            }
        });
        this.#stops = [unlisten, unsubscribe];
    }

    cleanup(): void {
        this.#stops.forEach((stop) => stop());
        this.#stops = [];
    }

    async load(repoId: string): Promise<void> {
        // Noted at once, so that the same repo is not asked for twice.
        if (!this.#leftOut.has(repoId)) this.#leftOut.set(repoId, []);
        try {
            this.#leftOut.set(repoId, (await this.api.getGraphLayout(repoId)).left_out);
        } catch (error) {
            await warn("could not read the left-out folders", {
                repo_id: repoId,
                error: String(error),
            });
        }
    }

    // True when the folder has a note that is not left out of the graph.
    has(repoId: string, folder: string): boolean {
        const leftOut = this.#leftOut.get(repoId) ?? [];
        return (get(this.trees)[repoId]?.entries ?? []).some(
            (entry) =>
                entry.kind === "Note" &&
                entry.path.startsWith(`${folder}/`) &&
                !GraphScene.isUnder(entry.path.slice(0, entry.path.lastIndexOf("/")), leftOut),
        );
    }
}
