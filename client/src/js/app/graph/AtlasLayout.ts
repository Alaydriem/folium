import type { AtlasIsland } from "./AtlasIsland";

/** Places the closed notebooks in rows, so that no two of them overlap. */
export class AtlasLayout {
    private static readonly LEAST = 60;
    private static readonly MOST = 141;
    private static readonly GAP = 24;
    // The width that one column takes at least, where the picture has room for two.
    private static readonly COLUMN = 280;

    static islands(notebooks: { repo: string; count: number }[], width: number): AtlasIsland[] {
        if (!notebooks.length || width <= 0) return [];
        const fit = Math.max(2, Math.min(4, Math.floor(width / AtlasLayout.COLUMN)));
        const columns = Math.min(fit, notebooks.length);
        const cell = width / columns;
        const scale = Math.min(1, (cell - AtlasLayout.GAP) / (2 * AtlasLayout.MOST));
        const sized = notebooks.map((one) => ({
            ...one,
            r:
                scale *
                Math.min(
                    AtlasLayout.MOST,
                    Math.max(AtlasLayout.LEAST, 20 + 13 * Math.sqrt(one.count)),
                ),
        }));
        const islands: AtlasIsland[] = [];
        let top = 0;
        for (let start = 0; start < sized.length; start += columns) {
            const row = sized.slice(start, start + columns);
            const height = 2 * Math.max(...row.map((one) => one.r)) + AtlasLayout.GAP;
            row.forEach((one, column) => {
                islands.push({ ...one, x: cell * (column + 0.5), y: top + height / 2 });
            });
            top += height;
        }
        return islands;
    }
}
