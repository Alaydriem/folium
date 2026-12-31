import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { get, writable, type Readable, type Writable } from "svelte/store";
import type { LookColor, LookIcon, SetLook } from "../bindings";
import { RepoLook } from "./RepoLook";
import type { Api } from "./services/Api";
import type { ApiEvents } from "./services/ApiEvents";

/** The icons, colors, pins, covers and sets of each repo that is open. */
export class LookManager {
    private readonly lookStore: Writable<Record<string, RepoLook>> = writable({});
    public readonly looks: Readable<Record<string, RepoLook>> = {
        subscribe: this.lookStore.subscribe,
    };

    private readonly reading = new Map<string, Promise<void>>();
    private readonly stale = new Set<string>();
    private stops: (() => void)[] = [];

    constructor(
        private readonly api: Api,
        private readonly events: ApiEvents,
        // The repos that are open are those with a tree of files.
        private readonly open: Readable<Record<string, unknown>>,
    ) {}

    async start(): Promise<void> {
        this.cleanup();
        const unlisten: UnlistenFn = await this.events.onLookChanged(({ repo_id }) => {
            if (get(this.lookStore)[repo_id] || this.reading.has(repo_id)) void this.load(repo_id);
        });
        const unsubscribe = this.open.subscribe((repos) => {
            const looks = get(this.lookStore);
            for (const repoId of Object.keys(repos)) {
                if (!looks[repoId] && !this.reading.has(repoId)) void this.load(repoId);
            }
        });
        this.stops = [unlisten, unsubscribe];
    }

    cleanup(): void {
        this.stops.forEach((stop) => stop());
        this.stops = [];
    }

    // Reads the look. A call while a read runs asks for one more read after it.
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

    folderOf(repoId: string, path: string): { icon: LookIcon | null; color: LookColor | null } {
        return get(this.lookStore)[repoId]?.folderOf(path) ?? { icon: null, color: null };
    }

    isPinned(repoId: string, path: string): boolean {
        return get(this.lookStore)[repoId]?.isPinned(path) ?? false;
    }

    pins(repoId: string): readonly string[] {
        return get(this.lookStore)[repoId]?.pins ?? [];
    }

    coverOf(repoId: string, path: string): string | null {
        return get(this.lookStore)[repoId]?.coverOf(path) ?? null;
    }

    // Null for a folder that is not a set.
    setOf(repoId: string, path: string): SetLook | null {
        return get(this.lookStore)[repoId]?.setOf(path) ?? null;
    }

    setIcon(repoId: string, path: string, icon: LookIcon | null): Promise<void> {
        return this.api.setFolderLook(repoId, { kind: "Icon", path, icon });
    }

    setColor(repoId: string, path: string, color: LookColor | null): Promise<void> {
        return this.api.setFolderLook(repoId, { kind: "Color", path, color });
    }

    // Whether the folder itself is hidden, not one above it.
    isFolderHidden(repoId: string, path: string): boolean {
        return get(this.lookStore)[repoId]?.hidden.has(path) ?? false;
    }

    setHidden(repoId: string, path: string, hidden: boolean): Promise<void> {
        return this.api.setFolderLook(repoId, { kind: "Hidden", path, hidden });
    }

    setPin(repoId: string, path: string, pinned: boolean): Promise<void> {
        return this.api.setPin(repoId, path, pinned);
    }

    setCover(repoId: string, path: string, cover: string | null): Promise<void> {
        return this.api.setCover(repoId, path, cover);
    }

    markSet(repoId: string, path: string, marked: boolean): Promise<void> {
        return this.api.markSet(repoId, path, marked);
    }

    chooseSetCover(repoId: string, path: string, cover: string | null): Promise<void> {
        return this.api.chooseSetCover(repoId, path, cover);
    }

    private async read(repoId: string): Promise<void> {
        // The first pass must not run before `load` has noted that a read runs.
        await Promise.resolve();
        do {
            this.stale.delete(repoId);
            try {
                const look = new RepoLook(await this.api.getLook(repoId));
                this.lookStore.update((all) => ({ ...all, [repoId]: look }));
            } catch (error) {
                await warn("the look of a repo was not read", {
                    repo_id: repoId,
                    error: String(error),
                });
            }
        } while (this.stale.has(repoId));
    }
}
