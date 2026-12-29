import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { derived, type Readable } from "svelte/store";
import type { Repo } from "../bindings";
import type { Confirm } from "./overlay/Confirm";
import type { Api } from "./services/Api";
import type { ApiEvents } from "./services/ApiEvents";
import { AppStore } from "./services/AppStore";
import type { TabManager } from "./TabManager";

/**
 * The notifications of a phone: the one question about them, and the tap on one. A computer asks
 * for a Sync page in the same way, from its icon by the clock.
 */
export class NoticePrompt {
    private static readonly KEY = "notices_asked";

    private stops: (() => void)[] = [];
    private asking = false;
    // The notebooks whose switch is on, or none while a screen covers the others.
    private synced: Repo[] = [];

    constructor(
        private readonly mobile: boolean,
        private readonly api: Api,
        private readonly events: ApiEvents,
        private readonly tabs: TabManager,
        private readonly confirm: Confirm,
    ) {}

    /**
     * Call when the list of repos was read and the tabs are there. The question waits while
     * `covered` holds something that it must not lie over.
     */
    async start(repos: Readable<Repo[]>, covered: Readable<unknown>): Promise<void> {
        const heard: UnlistenFn = await this.events.onOpenSync(() => void this.open());
        this.stops.push(heard);
        // A tap can also have started Folium.
        await this.open();
        if (!this.mobile) return;
        const wanted = derived([repos, covered], ([all, screen]) =>
            screen ? [] : all.filter((repo) => repo.settings.sync_on),
        );
        this.stops.push(
            wanted.subscribe((now) => {
                this.synced = now;
                if (now.length) void this.ask();
            }),
        );
    }

    stop(): void {
        this.stops.forEach((stop) => stop());
        this.stops = [];
    }

    // Whether one of them has an address. A switch that is on with none keeps versions here only.
    private async addressed(repos: Repo[]): Promise<boolean> {
        const found = await Promise.all(
            // A folder that is gone gives no address.
            repos.map((repo) => this.api.repoAddress(repo.id).catch(() => null)),
        );
        return found.some((address) => address !== null);
    }

    private async open(): Promise<void> {
        try {
            const repoId = await this.api.takeOpenSync();
            if (repoId) await this.tabs.reveal({ kind: "sync", repoId });
        } catch (error) {
            await warn("the repo of a notice did not open", { error: String(error) });
        }
    }

    private async ask(): Promise<void> {
        if (this.asking) return;
        this.asking = true;
        try {
            const store = await AppStore.load();
            if (await store.get<boolean>(NoticePrompt.KEY)) return;
            // Read again when the list or what covers it changed in the meantime.
            let looked: Repo[];
            do {
                looked = this.synced;
                const addressed = await this.addressed(looked);
                if (looked === this.synced && !addressed) return;
            } while (looked !== this.synced);
            const yes = await this.confirm.ask({
                title: "Show a notification when sync fails?",
                body: "Folium tells you when changes are only on this phone.",
                action: "Allow",
                cancel: "Not now",
            });
            await store.set(NoticePrompt.KEY, true);
            await store.save();
            if (yes) await this.api.askNotices();
        } catch (error) {
            await warn("the question about notifications failed", { error: String(error) });
        }
    }
}
