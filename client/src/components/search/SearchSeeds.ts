import type { SearchSeed } from "./SearchSeed";

/** Opens search with words or a folder already chosen. */
export class SearchSeeds {
    private static wanted: SearchSeed | null = null;
    private static opener: (() => void) | null = null;

    // Says how this window opens search.
    static bind(open: () => void): void {
        SearchSeeds.opener = open;
    }

    static search(query: string, folder = "", repoId = ""): void {
        SearchSeeds.wanted = { query, folder, repoId };
        SearchSeeds.opener?.();
    }

    // The first line of the words that are chosen in a note. A quote in it ends a phrase, so
    // that the note is still found.
    static phrase(chosen: string): string {
        const line = chosen.split("\n").find((one) => one.trim()) ?? "";
        return line
            .split('"')
            .map((part) => part.trim())
            .filter(Boolean)
            .map((part) => (/\s/.test(part) ? `"${part}"` : part))
            .join(" ");
    }

    static take(): SearchSeed {
        const seed = SearchSeeds.wanted ?? { query: "", folder: "", repoId: "" };
        SearchSeeds.wanted = null;
        return seed;
    }
}
