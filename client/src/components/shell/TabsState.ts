import type { TabState } from "./TabState";

export interface TabsState {
    tabs: TabState[];
    activeId: string | null;
    // The tabs whose screen stays mounted, the one used last first.
    alive: string[];
}
