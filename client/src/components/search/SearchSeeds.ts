import type { SearchSeed } from "./SearchSeed";

/** Opens search with words or a folder already chosen. */
export class SearchSeeds {
    private static wanted: SearchSeed | null = null;
    private static opener: (() => void) | null = null;

    // Says how this window opens search.
    static bind(open: () => void): void {
        SearchSeeds.opener = open;
    }

    static search(query: string, folder = ""): void {
        SearchSeeds.wanted = { query, folder };
        SearchSeeds.opener?.();
    }

    static take(): SearchSeed {
        const seed = SearchSeeds.wanted ?? { query: "", folder: "" };
        SearchSeeds.wanted = null;
        return seed;
    }
}
