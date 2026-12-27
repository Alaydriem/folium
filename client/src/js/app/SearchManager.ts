import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get, writable, type Readable, type Writable } from "svelte/store";
import type { SearchKind } from "../../components/search/SearchKind";
import type { SearchState } from "../../components/search/SearchState";
import type { SearchHit } from "../bindings";
import type { Api } from "./services/Api";

/** One open search: what is asked for, what came back and which result is chosen. */
export class SearchManager {
    // The results that the list draws. The counts are of all of them.
    static readonly LIMIT = 100;

    private readonly store: Writable<SearchState>;
    public readonly state: Readable<SearchState>;

    // All that the last answer held, before the kind and the folder leave some out.
    private found: SearchHit[] = [];
    private asked = 0;

    constructor(
        private readonly api: Api,
        private readonly repoIds: () => string[],
        private readonly repoId: string,
        private readonly folder = "",
    ) {
        this.store = writable({
            query: "",
            scope: "repo",
            kind: "all",
            hits: [],
            matches: 0,
            notes: 0,
            selected: 0,
            answered: false,
            failed: false,
        });
        this.state = { subscribe: this.store.subscribe };
    }

    // An answer to an earlier query is dropped, whenever it arrives.
    async search(query: string): Promise<void> {
        const asked = ++this.asked;
        this.store.update((state) => ({ ...state, query }));
        if (!query.trim()) return this.take([], false);
        const all = get(this.store).scope === "all";
        const repoIds = all ? this.repoIds() : [this.repoId].filter(Boolean);
        try {
            const answer = await this.api.search({ query, repo_ids: repoIds });
            if (asked === this.asked) this.take(answer.hits, true);
        } catch {
            if (asked !== this.asked) return;
            this.take([], true, true);
            // The words that were searched for can be the words of a note, so they stay out.
            await warn("a search failed", { repo_id: this.repoId });
        }
    }

    scope(scope: SearchState["scope"]): Promise<void> {
        this.store.update((state) => ({ ...state, scope }));
        return this.search(get(this.store).query);
    }

    show(kind: SearchKind): void {
        this.store.update((state) => ({ ...state, kind, ...this.shown(kind), selected: 0 }));
    }

    // Moves the choice, around the ends.
    step(by: number): void {
        this.store.update((state) => {
            const count = state.hits.length;
            if (count === 0) return state;
            return { ...state, selected: (state.selected + by + count) % count };
        });
    }

    choose(selected: number): void {
        this.store.update((state) => ({ ...state, selected }));
    }

    chosen(): SearchHit | null {
        const { hits, selected } = get(this.store);
        return hits[selected] ?? null;
    }

    private take(found: SearchHit[], answered: boolean, failed = false): void {
        this.found = found;
        this.store.update((state) => ({
            ...state,
            ...this.shown(state.kind),
            selected: 0,
            answered,
            failed,
        }));
    }

    // Names come first, so that the arrows move in the order of the list.
    private shown(kind: SearchKind): Pick<SearchState, "hits" | "matches" | "notes"> {
        const only = this.folder && this.repoId;
        const hits = this.found.filter(
            (hit) =>
                (!only ||
                    (hit.repo_id === this.repoId && hit.path.startsWith(`${this.folder}/`))) &&
                (kind === "all" || (kind === "notes") === (hit.kind === "Note")),
        );
        hits.sort((a, b) => Number(b.name_match) - Number(a.name_match));
        return {
            hits: hits.slice(0, SearchManager.LIMIT),
            matches: hits.reduce((sum, hit) => sum + hit.matches, 0),
            // The count is of the notes that hold a match, so a name alone does not count.
            notes: hits.filter((hit) => hit.kind === "Note" && hit.matches > 0).length,
        };
    }
}
