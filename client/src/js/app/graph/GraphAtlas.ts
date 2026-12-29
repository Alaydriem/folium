import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { derived, get, writable, type Readable, type Writable } from "svelte/store";
import type { Repo, TreeEntry } from "../../bindings";
import type { LookManager } from "../LookManager";
import type { Api } from "../services/Api";
import type { ApiEvents } from "../services/ApiEvents";
import type { AtlasIsland } from "./AtlasIsland";
import { AtlasLayout } from "./AtlasLayout";
import { GraphManager } from "./GraphManager";

/**
 * The notebooks of the graph: open beside each other, or closed as circles when there are many.
 * A closed notebook is read only for its number of notes, and its graph when it is opened.
 */
export class GraphAtlas {
    // With more notebooks than this they are closed.
    static readonly OPEN = 4;

    // The one notebook that was opened alone.
    readonly focused: Readable<string | null>;
    // The notes of each shown notebook.
    readonly counts: Readable<Record<string, number>>;
    // The notebooks whose notes could not be counted.
    readonly broken: Readable<string[]>;
    readonly closed: Readable<AtlasIsland[]>;

    #focused: Writable<string | null> = writable(null);
    #counts: Writable<Record<string, number>> = writable({});
    #broken: Writable<string[]> = writable([]);
    #width: Writable<number> = writable(0);
    #chosen: Repo[] = [];
    #shown: Repo[] = [];
    #trees: Record<string, { entries: TreeEntry[] }> = {};
    #asked = new Set<string>();
    #managers = new Map<string, { manager: GraphManager; stop: () => void }>();
    #stops: (() => void)[] = [];
    #gone = false;
    // The notebook whose graph shows by itself.
    #alone: string | null = null;

    constructor(
        private readonly api: Api,
        private readonly events: ApiEvents,
        private readonly looks: LookManager,
        trees: Readable<Record<string, { entries: TreeEntry[] }>>,
        view: { shown: Readable<Repo[]>; chosen: Readable<Repo[]> },
    ) {
        this.focused = { subscribe: this.#focused.subscribe };
        this.counts = { subscribe: this.#counts.subscribe };
        this.broken = { subscribe: this.#broken.subscribe };
        this.closed = derived(
            [view.chosen, this.#counts, this.#width],
            ([$chosen, $counts, $width]) =>
                AtlasLayout.islands(
                    $chosen.map((repo) => ({ repo: repo.id, count: $counts[repo.id] ?? 0 })),
                    $width,
                ),
        );
        this.#stops = [
            trees.subscribe((all) => {
                this.#trees = all;
                this.#count();
            }),
            view.shown.subscribe((shown) => {
                this.#shown = shown;
                this.#count();
            }),
            view.chosen.subscribe((chosen) => this.#look(chosen)),
        ];
        void events
            .onRepoChanged(({ repo_id }) => {
                if (this.#asked.delete(repo_id)) this.#count();
            })
            .then((stop) => {
                if (this.#gone) stop();
                else this.#stops.push(stop);
            });
    }

    static modeOf(notebooks: number): "open" | "closed" {
        return notebooks > GraphAtlas.OPEN ? "closed" : "open";
    }

    get mode(): "open" | "closed" {
        return GraphAtlas.modeOf(this.#chosen.length);
    }

    get islands(): AtlasIsland[] {
        return get(this.closed);
    }

    resize(width: number): void {
        this.#width.set(width);
    }

    enter(id: string): void {
        this.#focused.set(id);
        this.#drop();
    }

    // Says which graph shows by itself, so that it is kept also when it is not chosen.
    showing(id: string | null): void {
        this.#alone = id;
        this.#drop();
    }

    leave(): void {
        this.#focused.set(null);
        this.#drop();
    }

    // The graph of one notebook, read from the first call on.
    manager(id: string): GraphManager {
        let held = this.#managers.get(id);
        if (!held) {
            const manager = new GraphManager(this.api, id, this.looks);
            held = { manager, stop: manager.watch(this.events) };
            this.#managers.set(id, held);
        }
        return held.manager;
    }

    destroy(): void {
        this.#gone = true;
        this.#stops.forEach((stop) => stop());
        this.#managers.forEach((held) => held.stop());
        this.#managers.clear();
    }

    #look(chosen: Repo[]): void {
        const ids = (list: Repo[]) => list.map((repo) => repo.id).join(" ");
        const changed = ids(this.#chosen) !== ids(chosen);
        this.#chosen = chosen;
        const focused = get(this.#focused);
        if (changed && focused !== null && !chosen.some((repo) => repo.id === focused)) {
            this.#focused.set(null);
        }
        this.#drop();
    }

    // Keeps the graphs that show: the opened one, and the chosen ones while they are open.
    #drop(): void {
        const keep = new Set([get(this.#focused), this.#alone]);
        if (this.mode === "open") this.#chosen.forEach((repo) => keep.add(repo.id));
        for (const [id, held] of this.#managers) {
            if (keep.has(id)) continue;
            held.stop();
            this.#managers.delete(id);
        }
    }

    // One notebook alone needs no count.
    #count(): void {
        if (this.#shown.length < 2) return;
        for (const repo of this.#shown) {
            if (repo.missing) continue;
            const entries = this.#trees[repo.id]?.entries;
            if (entries?.length) {
                this.#set(repo.id, entries.filter((entry) => entry.kind === "Note").length);
            } else if (!this.#asked.has(repo.id)) void this.#read(repo.id);
        }
    }

    async #read(id: string): Promise<void> {
        this.#asked.add(id);
        try {
            this.#set(id, await this.api.countNotes(id));
            this.#broken.update((all) => all.filter((one) => one !== id));
        } catch (error) {
            this.#broken.update((all) => (all.includes(id) ? all : [...all, id]));
            await warn("could not count the notes of a repo", {
                repo_id: id,
                error: String(error),
            });
        }
    }

    #set(id: string, count: number): void {
        if (get(this.#counts)[id] !== count)
            this.#counts.update((all) => ({ ...all, [id]: count }));
    }
}
