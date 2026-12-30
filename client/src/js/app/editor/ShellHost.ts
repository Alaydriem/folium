import { openUrl } from "@tauri-apps/plugin-opener";
import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get, type Readable } from "svelte/store";
import { TargetKinds } from "../../../components/shell/TargetKinds";
import { UnreadEntry } from "../../../components/shell/UnreadEntry";
import type { LinkArrival } from "../links/LinkArrival";
import type { TabManager } from "../TabManager";
import type { Api } from "../services/Api";
import type { TreeManager } from "../TreeManager";
import type { EditorHost } from "./EditorHost";
import type { HeadingRequests } from "./HeadingRequests";

/** The window as the editor sees it: tabs, the system's browser and its apps. */
export class ShellHost implements EditorHost {
    constructor(
        private readonly api: Api,
        private readonly repoId: string,
        private readonly tabs: TabManager,
        private readonly headings: HeadingRequests,
        private readonly tree: TreeManager,
        private readonly arrivals: Readable<Pick<LinkArrival, "follow"> | null>,
    ) {}

    openNote(path: string, options: { newTab: boolean; heading?: string }): void {
        if (options.heading) this.headings.ask(this.repoId, path, options.heading);
        void this.tabs.open(
            { kind: "note", repoId: this.repoId, path },
            { newTab: options.newTab },
        );
    }

    openFile(path: string, newTab: boolean): void {
        const entries = get(this.tree.trees)[this.repoId]?.entries;
        // The list knows by its content whether a file is text. The ending is a guess.
        const entry = entries?.find((one) => one.path === path) ?? UnreadEntry.of(path);
        const kind = TargetKinds.of(entry.kind);
        if (kind) void this.tabs.open({ kind, repoId: this.repoId, path }, { newTab });
        else void this.api.openExternal(this.repoId, path).catch(() => this.#failed());
    }

    openWeb(address: string): void {
        // A link of Folium stays in the window, and never goes to the system.
        if (/^folium:/i.test(address)) {
            void get(this.arrivals)?.follow(this.api.findLink(address));
            return;
        }
        // Only addresses that the system opens in a browser or a mail program.
        const full = /^www\./i.test(address) ? `https://${address}` : address;
        if (!/^(https?|mailto):/i.test(full)) return;
        void openUrl(full).catch(() => this.#failed());
    }

    #failed(): void {
        void warn("a link did not open", { repo_id: this.repoId });
    }
}
