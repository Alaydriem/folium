import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get, writable, type Readable, type Writable } from "svelte/store";
import { AppStore } from "./services/AppStore";

/** The notebooks whose files stand open in the sidebar of this device. */
export class OpenRepos {
    private static readonly KEY = "open_repos";

    private readonly openStore: Writable<string[]> = writable([]);
    public readonly open: Readable<string[]> = { subscribe: this.openStore.subscribe };

    // False until a choice was saved on this device.
    private chosen = false;
    private writes: Promise<unknown> = Promise.resolve();

    async start(): Promise<void> {
        const kept = await (await AppStore.load()).get<string[]>(OpenRepos.KEY);
        this.chosen = !!kept;
        this.openStore.set(kept ?? []);
    }

    // The first start on a device opens one notebook, so that files are seen.
    seed(id: string): void {
        if (this.chosen) return;
        void this.toggle(id, true);
    }

    toggle(id: string, open?: boolean): Promise<void> {
        const ids = get(this.openStore);
        const next = open ?? !ids.includes(id);
        if (next === ids.includes(id)) return Promise.resolve();
        return this.keep(next ? [...ids, id] : ids.filter((entry) => entry !== id));
    }

    private async keep(ids: string[]): Promise<void> {
        this.chosen = true;
        this.openStore.set(ids);
        const next = this.writes.then(async () => {
            try {
                const store = await AppStore.load();
                await store.set(OpenRepos.KEY, get(this.openStore));
                await store.save();
            } catch (error) {
                await warn("the open notebooks were not saved", { error: String(error) });
            }
        });
        this.writes = next;
        await next;
    }
}
