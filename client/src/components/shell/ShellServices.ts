import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get, writable, type Writable } from "svelte/store";
import type { Snippet } from "svelte";
import { FileImporter } from "../../js/app/files/FileImporter";
import { FolderUses } from "../../js/app/files/FolderUses";
import { GraphFolders } from "../../js/app/graph/GraphFolders";
import type { LinkArrival } from "../../js/app/links/LinkArrival";
import { LookManager } from "../../js/app/LookManager";
import { LostText } from "../../js/app/LostText";
import type { OpenRepos } from "../../js/app/OpenRepos";
import { Overlays } from "../../js/app/overlay/Overlays";
import { RepoManager } from "../../js/app/RepoManager";
import type { ShownRepos } from "../../js/app/ShownRepos";
import { ViewChoice } from "../../js/app/ViewChoice";
import type { Api } from "../../js/app/services/Api";
import type { ApiEvents } from "../../js/app/services/ApiEvents";
import { TabManager } from "../../js/app/TabManager";
import { TreeManager } from "../../js/app/TreeManager";
import { WindowDrag } from "../../js/app/WindowDrag";
import { FlushRegistry } from "./FlushRegistry";
import type { PickerRequest } from "./PickerRequest";
import type { PlatformTraits } from "./PlatformTraits";
import type { SettingsPage } from "./SettingsPage";
import type { SettingsPart } from "./SettingsPart";
import { ShellMenus } from "./ShellMenus";
import type { WindowPort } from "./WindowPort";

/** The managers of one window, made once and handed down. */
export class ShellServices {
    readonly overlays = new Overlays();
    readonly flushes = new FlushRegistry();
    readonly lost: LostText;
    readonly importer: FileImporter;
    readonly tabs: TabManager;
    readonly repos: RepoManager;
    readonly shown: ShownRepos;
    readonly opened: OpenRepos;
    readonly tree: TreeManager;
    readonly folderUses: FolderUses;
    readonly looks: LookManager;
    readonly menus: ShellMenus;
    readonly graphFolders: GraphFolders;
    // The bars that move the window. A phone or tablet has no window to move.
    readonly drag: WindowDrag | null;
    // Counts the requests to open search.
    readonly searches: Writable<number> = writable(0);
    // What follows a folium link. The window sets it, because its question is drawn there.
    readonly arrivals: Writable<Pick<LinkArrival, "follow"> | null> = writable(null);
    // The folder whose picker was asked for.
    readonly pickers: Writable<PickerRequest | null> = writable(null);
    // The page that the settings show.
    readonly settingsPage: Writable<SettingsPage> = writable({ repoId: null });
    // What a screen shows at the right end of the tab row, by tab id.
    readonly rowEnds: Writable<Record<string, Snippet>> = writable({});

    constructor(
        readonly api: Api,
        readonly events: ApiEvents,
        readonly window: WindowPort,
        readonly platform: PlatformTraits,
    ) {
        const { question, panel } = this.overlays.store;
        this.lost = new LostText(
            this.flushes,
            this.overlays.confirm,
            () => api.showWindow(),
            () => get(question) !== null || get(panel) !== null,
        );
        this.importer = new FileImporter(api, this.overlays, this.flushes);
        this.tabs = new TabManager(this.flushes, () =>
            this.overlays.toast.show("Could not save. The tab stays open."),
        );
        this.repos = new RepoManager(api, events, this.tabs, this.flushes, (message) =>
            // With a button, the message stays long enough to read.
            this.overlays.toast.show(message, { label: "OK", run: () => {} }),
        );
        this.shown = this.repos.shown;
        this.opened = this.repos.opened;
        // A tab that is asked for is seen: with a repo on the device, the screen of the backup
        // makes way. With none there is nothing behind it.
        this.tabs.onShow(() => {
            const { repos, waiting } = this.repos;
            if (get(waiting.screen) && get(repos).length) waiting.leave();
        });
        this.tree = new TreeManager(api, events, this.tabs, this.flushes);
        this.folderUses = new FolderUses(this.tree);
        this.looks = new LookManager(api, events, this.tree.trees);
        this.menus = new ShellMenus(this.tabs, this.tree);
        this.graphFolders = new GraphFolders(api, events, this.tree.trees);
        this.drag = platform.mobile
            ? null
            : new WindowDrag(() =>
                  window
                      .startDragging()
                      .catch((error) =>
                          warn("the window did not start to move", { error: String(error) }),
                      ),
              );
    }

    // Each view keeps its own choice of the shown notebooks.
    viewChoice(): ViewChoice {
        return new ViewChoice(this.shown.shown);
    }

    // The page is set after the tab shows, so that a part of it can be brought into view.
    async openSettings(repoId: string | null, part?: SettingsPart): Promise<void> {
        await this.tabs.reveal({ kind: "repos", repoId: "" });
        this.settingsPage.set({ repoId, part });
    }

    // The page that gives a notebook its address.
    setUpSync(repoId: string): Promise<void> {
        return this.tabs.reveal({ kind: "setup", repoId });
    }

    search(): void {
        this.searches.update((count) => count + 1);
    }
}
