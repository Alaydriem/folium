import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { get, writable, type Readable, type Writable } from "svelte/store";
import type { FlushRegistry } from "../../components/shell/FlushRegistry";
import type { AddRepo, AppSettings, Repo, RepoSettings, SyncState, SyncTrouble } from "../bindings";
import type { Api } from "./services/Api";
import type { ApiEvents } from "./services/ApiEvents";
import { AppStore } from "./services/AppStore";
import { AuthorSetup } from "./AuthorSetup";
import { CloneManager } from "./CloneManager";
import { SyncPrompt } from "./SyncPrompt";
import type { TabManager } from "./TabManager";

/** The list of repos, the one that the sidebar shows and the sync state of each. */
export class RepoManager {
    private static readonly KEY = "repo";

    private readonly reposStore: Writable<Repo[]> = writable([]);
    private readonly currentStore: Writable<string | null> = writable(null);
    private readonly syncStore: Writable<Record<string, SyncState>> = writable({});
    private readonly troubleStore: Writable<Record<string, SyncTrouble>> = writable({});
    private readonly readyStore: Writable<boolean> = writable(false);
    private readonly failureStore: Writable<string | null> = writable(null);

    public readonly repos: Readable<Repo[]> = { subscribe: this.reposStore.subscribe };
    public readonly current: Readable<string | null> = { subscribe: this.currentStore.subscribe };
    public readonly sync: Readable<Record<string, SyncState>> = {
        subscribe: this.syncStore.subscribe,
    };
    // The repos that do not sync without the person.
    public readonly troubles: Readable<Record<string, SyncTrouble>> = {
        subscribe: this.troubleStore.subscribe,
    };
    // False until the list was read once.
    public readonly ready: Readable<boolean> = { subscribe: this.readyStore.subscribe };
    // Why the list could not be read.
    public readonly failure: Readable<string | null> = { subscribe: this.failureStore.subscribe };

    private readonly marksStore: Writable<boolean | null> = writable(null);
    // The choice about Markdown marks. Null until it is changed in this window.
    public readonly showMarks: Readable<boolean | null> = {
        subscribe: this.marksStore.subscribe,
    };

    public readonly clones: CloneManager;
    public readonly author: AuthorSetup;

    private unlisten: UnlistenFn[] = [];
    private readonly prompt: SyncPrompt;

    constructor(
        private readonly api: Api,
        private readonly events: ApiEvents,
        private readonly tabs: TabManager,
        private readonly flushes: FlushRegistry,
    ) {
        this.prompt = new SyncPrompt(tabs);
        this.author = new AuthorSetup(api);
        this.clones = new CloneManager(api, (request) => this.add(request));
    }

    async start(): Promise<void> {
        this.cleanup();
        this.unlisten = [
            await this.events.onReposChanged(() => void this.load()),
            await this.events.onCloneProgress((progress) => this.clones.see(progress)),
            await this.events.onSyncState(({ repo_id, state }) => this.show(repo_id, state)),
            await this.events.onSyncTrouble(({ repo_id, trouble }) =>
                this.warnOf(repo_id, trouble),
            ),
        ];
        const kept = await (await AppStore.load()).get<string>(RepoManager.KEY);
        this.currentStore.set(kept ?? null);
        await this.load();
        // Not awaited: the window must not wait for an answer.
        if (get(this.reposStore).some((repo) => repo.settings.sync_on)) void this.author.ask();
    }

    cleanup(): void {
        this.unlisten.forEach((stop) => stop());
        this.unlisten = [];
    }

    async load(): Promise<void> {
        let repos: Repo[];
        try {
            repos = await this.api.listRepos();
        } catch (error) {
            this.failureStore.set(String(error));
            this.readyStore.set(true);
            await warn("the list of repos was not read", { error: String(error) });
            return;
        }
        this.failureStore.set(null);
        this.reposStore.set(repos);
        const current = get(this.currentStore);
        if (!repos.some((repo) => repo.id === current)) {
            this.currentStore.set(repos[0]?.id ?? null);
        }
        await this.tabs.keepRepos(repos.map((repo) => repo.id));
        const known = new Set(repos.map((repo) => repo.id));
        this.troubleStore.update((all) =>
            Object.fromEntries(Object.entries(all).filter(([id]) => known.has(id))),
        );
        await Promise.all(
            repos.flatMap((repo) => [this.readSync(repo.id), this.readTrouble(repo.id)]),
        );
        this.readyStore.set(true);
    }

    async select(repoId: string): Promise<void> {
        if (get(this.currentStore) === repoId) return;
        if (!get(this.reposStore).some((repo) => repo.id === repoId)) return;
        this.currentStore.set(repoId);
        const store = await AppStore.load();
        await store.set(RepoManager.KEY, repoId);
        await store.save();
    }

    folderSyncs(root: string): Promise<boolean> {
        return this.api.folderSyncs(root);
    }

    async add(request: AddRepo): Promise<Repo> {
        const repo = await this.api.addRepo(request);
        await this.load();
        await this.select(repo.id);
        return repo;
    }

    // False when a screen of the repo could not save, and the repo then stays.
    async forget(repoId: string): Promise<boolean> {
        try {
            await this.flushes.flushRepo(repoId);
        } catch {
            return false;
        }
        await this.api.removeRepo(repoId);
        await this.load();
        return true;
    }

    async change(repoId: string, settings: Partial<RepoSettings>): Promise<void> {
        const before = get(this.reposStore).find((entry) => entry.id === repoId);
        // Before the first sync, so that no change waits for a name.
        if (settings.sync_on && !before?.settings.sync_on) await this.author.ask();
        const repo = get(this.reposStore).find((entry) => entry.id === repoId);
        if (!repo) return;
        const next = { ...repo.settings, ...settings };
        // The list shows the choice at once, so that a second change builds on the first.
        this.reposStore.update((all) =>
            all.map((entry) => (entry.id === repoId ? { ...entry, settings: next } : entry)),
        );
        try {
            await this.api.updateRepo(repoId, repo.name, next);
        } finally {
            await this.load();
        }
    }

    // The token goes to the keyring of the system, and no call gives it back.
    saveToken(repoId: string, token: string): Promise<void> {
        return this.api.setRepoToken(repoId, token);
    }

    address(repoId: string): Promise<string | null> {
        return this.api.repoAddress(repoId);
    }

    /** A first address turns sync on. True when the address needs a token that is not there. */
    async saveAddress(repoId: string, address: string): Promise<boolean> {
        const repo = get(this.reposStore).find((entry) => entry.id === repoId);
        // Before the first sync, so that no change waits for a name.
        if (!repo?.settings.sync_on && (await this.api.repoAddress(repoId)) === null) {
            await this.author.ask();
        }
        try {
            return await this.api.setRepoAddress(repoId, address);
        } finally {
            await this.load();
        }
    }

    appSettings(): Promise<AppSettings> {
        return this.api.getAppSettings();
    }

    async setDeviceName(name: string): Promise<AppSettings> {
        const settings = await this.api.getAppSettings();
        return this.api.setAppSettings({ ...settings, device_name: name });
    }

    async setShowMarks(on: boolean): Promise<void> {
        const settings = await this.api.getAppSettings();
        await this.api.setAppSettings({ ...settings, show_marks: on });
        this.marksStore.set(on);
    }

    async syncNow(repoId: string): Promise<void> {
        this.show(repoId, await this.api.syncNow(repoId));
    }

    reveal(repoId: string): Promise<void> {
        return this.api.revealEntry(repoId, null);
    }

    private show(repoId: string, state: SyncState): void {
        this.syncStore.update((all) => ({ ...all, [repoId]: state }));
        void this.prompt.see(repoId, state);
    }

    private warnOf(repoId: string, trouble: SyncTrouble | null): void {
        this.troubleStore.update((all) => {
            const { [repoId]: _, ...others } = all;
            return trouble ? { ...others, [repoId]: trouble } : others;
        });
    }

    private async readTrouble(repoId: string): Promise<void> {
        try {
            this.warnOf(repoId, await this.api.getSyncTrouble(repoId));
        } catch (error) {
            await warn("the sync trouble was not read", { repo_id: repoId, error: String(error) });
        }
    }

    private async readSync(repoId: string): Promise<void> {
        try {
            this.show(repoId, await this.api.getSyncState(repoId));
        } catch (error) {
            await warn("the sync state was not read", { repo_id: repoId, error: String(error) });
        }
    }
}
