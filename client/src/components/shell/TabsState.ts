import type { TabSplit } from "./TabSplit";
import type { TabState } from "./TabState";

export interface TabsState {
    tabs: TabState[];
    activeId: string | null;
    // The tabs whose screen stays mounted, the one used last first.
    alive: string[];
    // Null when one tab is on screen. With a pair, the active tab is one of the two.
    split: TabSplit | null;
}
