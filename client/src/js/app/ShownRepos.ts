import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { derived, get, writable, type Readable, type Writable } from "svelte/store";
import type { Repo } from "../bindings";
import { AppStore } from "./services/AppStore";

/** The notebooks that this device shows. The hidden ones are kept, so a new one is shown. */
export class ShownRepos {
    private static readonly KEY = "hidden_repos";

    private readonly hiddenStore: Writable<string[]> = writable([]);
    public readonly shown: Readable<Repo[]>;

    private writes: Promise<unknown> = Promise.resolve();

    // The ids of the list as it was last, to tell a removed notebook from one not read yet.
    private known: string[] = [];

    constructor(private readonly repos: Readable<Repo[]>) {
        this.shown = derived([repos, this.hiddenStore], ([$repos, $hidden]) =>
            $repos.filter((repo) => !$hidden.includes(repo.id)),
        );
        // For as long as the window lives, as the list itself.
        repos.subscribe((all) => this.see(all.map((repo) => repo.id)));
    }

    async start(): Promise<void> {
        const kept = await (await AppStore.load()).get<string[]>(ShownRepos.KEY);
        this.hiddenStore.set(kept ?? []);
    }

    isShown(id: string): boolean {
        return !get(this.hiddenStore).includes(id);
    }

    toggle(id: string): Promise<void> {
        const hidden = get(this.hiddenStore);
        return this.keep(
            this.isShown(id) ? [...hidden, id] : hidden.filter((entry) => entry !== id),
        );
    }

    only(id: string): Promise<void> {
        const all = get(this.repos).map((repo) => repo.id);
        return this.keep(all.filter((entry) => entry !== id));
    }

    showAll(): Promise<void> {
        return this.keep([]);
    }

    private see(ids: string[]): void {
        const gone = this.known.filter((id) => !ids.includes(id));
        this.known = ids;
        const hidden = get(this.hiddenStore);
        const next = hidden.filter((id) => !gone.includes(id));
        if (next.length !== hidden.length) void this.keep(next);
    }

    // The view follows at once. A save that fails leaves the last saved choice for a later start.
    private async keep(hidden: string[]): Promise<void> {
        this.hiddenStore.set(hidden);
        const next = this.writes.then(async () => {
            try {
                const store = await AppStore.load();
                await store.set(ShownRepos.KEY, get(this.hiddenStore));
                await store.save();
            } catch (error) {
                await warn("the shown notebooks were not saved", { error: String(error) });
            }
        });
        this.writes = next;
        await next;
    }
}
