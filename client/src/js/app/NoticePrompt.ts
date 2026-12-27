import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { UnlistenFn } from "@tauri-apps/api/event";
import type { Readable } from "svelte/store";
import type { Repo } from "../bindings";
import type { Confirm } from "./overlay/Confirm";
import type { Api } from "./services/Api";
import type { ApiEvents } from "./services/ApiEvents";
import { AppStore } from "./services/AppStore";
import type { TabManager } from "./TabManager";

/** The notifications of a phone: the one question about them, and the tap on one. */
export class NoticePrompt {
    private static readonly KEY = "notices_asked";

    private stops: (() => void)[] = [];
    private asking = false;

    constructor(
        private readonly mobile: boolean,
        private readonly api: Api,
        private readonly events: ApiEvents,
        private readonly tabs: TabManager,
        private readonly confirm: Confirm,
    ) {}

    /** Call when the list of repos was read and the tabs are there. */
    async start(repos: Readable<Repo[]>): Promise<void> {
        if (!this.mobile) return;
        const heard: UnlistenFn = await this.events.onOpenSync(() => void this.open());
        this.stops.push(heard);
        // A tap can also have started Folium.
        await this.open();
        this.stops.push(
            repos.subscribe((all) => {
                if (all.some((repo) => repo.settings.sync_on)) void this.ask();
            }),
        );
    }

    stop(): void {
        this.stops.forEach((stop) => stop());
        this.stops = [];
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
