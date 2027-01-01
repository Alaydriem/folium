/** Where the person was in the Sync history of a tab, while the tab shows another screen. */
export class HistoryPlaces {
    private static readonly scrolls = new Map<string, number>();
    private static readonly shown = new Map<string, Record<string, boolean>>();

    static keep(key: string, scroll: number): void {
        HistoryPlaces.scrolls.set(key, scroll);
    }

    static scroll(key: string): number {
        return HistoryPlaces.scrolls.get(key) ?? 0;
    }

    // The sync shows all of its files.
    static open(key: string, entry: string): void {
        HistoryPlaces.shown.set(key, { ...HistoryPlaces.shown.get(key), [entry]: true });
    }

    static opened(key: string): Record<string, boolean> {
        return { ...HistoryPlaces.shown.get(key) };
    }
}
