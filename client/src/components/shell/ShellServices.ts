import { writable, type Writable } from "svelte/store";
import type { Snippet } from "svelte";
import { FileImporter } from "../../js/app/files/FileImporter";
import { GraphFolders } from "../../js/app/graph/GraphFolders";
import { LookManager } from "../../js/app/LookManager";
import { Overlays } from "../../js/app/overlay/Overlays";
import { RepoManager } from "../../js/app/RepoManager";
import type { Api } from "../../js/app/services/Api";
import type { ApiEvents } from "../../js/app/services/ApiEvents";
import { TabManager } from "../../js/app/TabManager";
import { TreeManager } from "../../js/app/TreeManager";
import { FlushRegistry } from "./FlushRegistry";
import type { PickerRequest } from "./PickerRequest";
import type { PlatformTraits } from "./PlatformTraits";
import { ShellMenus } from "./ShellMenus";
import type { WindowPort } from "./WindowPort";

/** The managers of one window, made once and handed down. */
export class ShellServices {
    readonly overlays = new Overlays();
    readonly flushes = new FlushRegistry();
    readonly importer: FileImporter;
    readonly tabs: TabManager;
    readonly repos: RepoManager;
    readonly tree: TreeManager;
    readonly looks: LookManager;
    readonly menus: ShellMenus;
    readonly graphFolders: GraphFolders;
    // Counts the requests to open search.
    readonly searches: Writable<number> = writable(0);
    // The folder whose picker was asked for.
    readonly pickers: Writable<PickerRequest | null> = writable(null);
    // What a screen shows at the right end of the tab row, by tab id.
    readonly rowEnds: Writable<Record<string, Snippet>> = writable({});

    constructor(
        readonly api: Api,
        readonly events: ApiEvents,
        readonly window: WindowPort,
        readonly platform: PlatformTraits,
    ) {
        this.importer = new FileImporter(api, this.overlays, this.flushes);
        this.tabs = new TabManager(this.flushes, () =>
            this.overlays.toast.show("Could not save. The tab stays open."),
        );
        this.repos = new RepoManager(api, events, this.tabs, this.flushes);
        this.tree = new TreeManager(api, events, this.tabs, this.flushes);
        this.looks = new LookManager(api, events, this.tree.trees);
        this.menus = new ShellMenus(this.tabs, this.tree);
        this.graphFolders = new GraphFolders(api, events, this.tree.trees);
    }

    search(): void {
        this.searches.update((count) => count + 1);
    }
}
