import type { TabTarget } from "./TabTarget";

export class TabState {
    // The places that the tab was at, oldest first. An empty tab has none.
    constructor(
        readonly id: string,
        readonly history: TabTarget[] = [],
        readonly index: number = history.length - 1,
        // A pinned tab stands first and does not close.
        readonly pinned: boolean = false,
    ) {}

    static target(tab: TabState | null | undefined): TabTarget | null {
        return tab?.history[tab.index] ?? null;
    }

    static same(a: TabTarget | null, b: TabTarget | null): boolean {
        return (
            a?.kind === b?.kind &&
            a?.repoId === b?.repoId &&
            (a?.path ?? "") === (b?.path ?? "") &&
            a?.entry === b?.entry &&
            a?.side === b?.side
        );
    }
}
