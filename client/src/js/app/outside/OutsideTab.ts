import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { writable, type Readable, type Writable } from "svelte/store";
import type { OutsideInfo } from "../../bindings";
import type { Api } from "../services/Api";
import type { ApiEvents } from "../services/ApiEvents";

/**
 * What the screen of an outside file knows about it: where it is, and whether it is there. The
 * file is watched from `start` to `stop`.
 */
export class OutsideTab {
    // How many screens watch each file, because one end of a watch ends it for all.
    private static readonly watched = new WeakMap<Api, Map<string, number>>();

    // Null until the first read.
    private readonly infoStore: Writable<OutsideInfo | null> = writable(null);
    public readonly info: Readable<OutsideInfo | null> = { subscribe: this.infoStore.subscribe };

    private heard: UnlistenFn | null = null;
    private watching: Promise<void> | null = null;
    private stopped = false;
    // The number of the latest read, so that an older answer does not count.
    private asked = 0;

    constructor(
        private readonly api: Api,
        private readonly events: ApiEvents,
        private readonly repoId: string,
        private readonly path: string,
    ) {}

    async start(): Promise<void> {
        const heard = await this.events.onOutsideChanged(({ repo_id, paths }) => {
            if (repo_id === this.repoId && paths.includes(this.path)) void this.read();
        });
        if (this.stopped) return heard();
        this.heard = heard;
        // Before the first read, so that no change between the two is lost.
        this.watching = this.watch();
        await this.watching;
        await this.read();
    }

    stop(): void {
        this.stopped = true;
        this.heard?.();
        this.heard = null;
        void this.watching?.then(() => this.unwatch());
        this.watching = null;
    }

    async read(): Promise<void> {
        const number = ++this.asked;
        try {
            const info = await this.api.outsideFile(this.repoId, this.path);
            if (number === this.asked) this.infoStore.set(info);
        } catch {
            // Not known to be gone, so the screen tries to open it and says what fails.
            if (number === this.asked) {
                const there = { shown: "", full: "", gone: false, unknown: false };
                this.infoStore.update((info) => info ?? there);
            }
            await warn("an outside file was not looked at", { repo_id: this.repoId });
        }
    }

    private async watch(): Promise<void> {
        this.count(1);
        try {
            await this.api.watchOutside(this.repoId, this.path, true);
        } catch {
            // The folder can be gone. The file then opens or not, with no news of changes.
            await warn("an outside file is not watched", { repo_id: this.repoId });
        }
    }

    private async unwatch(): Promise<void> {
        if (this.count(-1) > 0) return;
        try {
            await this.api.watchOutside(this.repoId, this.path, false);
        } catch {
            await warn("the watch of an outside file did not end", { repo_id: this.repoId });
        }
    }

    private count(by: number): number {
        let counts = OutsideTab.watched.get(this.api);
        if (!counts) OutsideTab.watched.set(this.api, (counts = new Map()));
        const key = `${this.repoId}\n${this.path}`;
        const count = (counts.get(key) ?? 0) + by;
        counts.set(key, count);
        return count;
    }
}
