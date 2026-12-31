import type { TabManager } from "../TabManager";
import type { LoadedPages } from "./LoadedPages";

/**
 * The pages that a click loaded, for as long as their tab is open. Nothing is kept on disk, so a
 * restart asks again.
 */
export class PageLoads {
    private static readonly ofWindow = new WeakMap<TabManager, PageLoads>();

    // By tab, each a file and a page.
    private readonly loaded = new Map<string, Set<string>>();

    private constructor(tabs: TabManager) {
        tabs.state.subscribe(({ tabs: open }) => {
            for (const id of this.loaded.keys()) {
                if (!open.some((tab) => tab.id === id)) this.loaded.delete(id);
            }
        });
    }

    static of(tabs: TabManager): PageLoads {
        let found = PageLoads.ofWindow.get(tabs);
        if (!found) PageLoads.ofWindow.set(tabs, (found = new PageLoads(tabs)));
        return found;
    }

    forTab(tabId: string, repoId: string): LoadedPages {
        const key = (path: string) => `${repoId}\n${path}`;
        return {
            has: (path) => this.loaded.get(tabId)?.has(key(path)) ?? false,
            add: (path) => {
                const pages = this.loaded.get(tabId) ?? new Set<string>();
                this.loaded.set(tabId, pages.add(key(path)));
            },
        };
    }
}
