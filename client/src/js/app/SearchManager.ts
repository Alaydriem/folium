import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { derived, get, writable, type Readable, type Writable } from "svelte/store";
import type { SearchFolder } from "../../components/search/SearchFolder";
import type { SearchKind } from "../../components/search/SearchKind";
import type { SearchState } from "../../components/search/SearchState";
import type { Repo, SearchGroup, SearchHit } from "../bindings";
import type { Api } from "./services/Api";

/**
 * One open search: what is asked for, what came back and which result is chosen. Each notebook
 * is asked by itself, so a slow or broken one holds back no other.
 */
export class SearchManager {
    // The results that the list draws. The counts are of all of them.
    static readonly LIMIT = 100;
    // The order of the groups in the list.
    static readonly GROUPS: readonly SearchGroup[] = ["Name", "Text", "Folder"];

    private readonly store: Writable<SearchState>;
    public readonly state: Readable<SearchState>;
    // The notebooks that no question goes to.
    public readonly notSearched: Readable<Repo[]>;

    // The hits of each notebook that answered, in the order in which they answered.
    private answers = new Map<string, SearchHit[]>();
    private failed = new Set<string>();
    private asked = 0;
    private pooled: Repo[] = [];
    private pooledKey: string | null = null;
    private inView: string[] = [];
    private viewed = false;
    // The result that the person moved to. It stays chosen while more results come.
    private moved: string | null = null;
    private titles = false;
    private readonly stops: (() => void)[];

    constructor(
        private readonly api: Api,
        repos: Readable<Repo[]>,
        // The notebooks that are asked, and those of them whose results show.
        pool: Readable<Repo[]>,
        chosen: Readable<Repo[]>,
        private folder: SearchFolder | null = null,
    ) {
        this.store = writable({
            query: "",
            kind: "all",
            hits: [],
            matches: 0,
            notes: 0,
            counts: {},
            selected: 0,
            answered: false,
            failed: [],
            broken: false,
            folder: folder?.path ?? "",
            titlesOnly: false,
        });
        this.state = { subscribe: this.store.subscribe };
        this.notSearched = derived([repos, pool], ([$repos, $pool]) => {
            const ids = new Set($pool.map((repo) => repo.id));
            return $repos.filter((repo) => !ids.has(repo.id));
        });
        this.stops = [
            chosen.subscribe((list) => this.view(list)),
            pool.subscribe((list) => this.hold(list)),
        ];
    }

    // An answer to an earlier query is dropped, whenever it arrives.
    async search(query: string): Promise<void> {
        const asked = ++this.asked;
        this.store.update((state) => ({ ...state, query }));
        const answers = new Map<string, SearchHit[]>();
        const failed = new Set<string>();
        if (!query.trim()) return this.take(answers, failed);
        // The list of the last query stays until the first answer to this one.
        const arrived = (repoId: string, hits: SearchHit[]) => {
            if (asked !== this.asked) return;
            answers.set(repoId, hits);
            if (this.answers !== answers) this.take(answers, failed);
            else this.publish();
        };
        for (const repo of this.pooled.filter((entry) => entry.missing)) {
            failed.add(repo.id);
            arrived(repo.id, []);
        }
        await Promise.all(
            this.pooled
                .filter((repo) => !repo.missing)
                .map(async ({ id }) => {
                    try {
                        const answer = await this.api.search({
                            query,
                            repo_ids: [id],
                            folder: this.folder?.repoId === id ? this.folder.path : null,
                            kinds: ["Note", "Artifact"],
                            fields: this.titles ? ["Title"] : ["Title", "Folder", "Text"],
                            from_path: null,
                            limit: 0,
                            moving: [],
                        });
                        arrived(id, answer.hits);
                    } catch {
                        if (asked !== this.asked) return;
                        failed.add(id);
                        arrived(id, []);
                        // The words searched for can be words of a note, so they stay out.
                        await warn("a search failed", { repo_id: id });
                    }
                }),
        );
    }

    // The answers that are on the way are of the other choice, so the question is asked again.
    titlesOnly(on: boolean): void {
        this.titles = on;
        this.store.update((state) => ({ ...state, titlesOnly: on }));
        void this.search(get(this.store).query);
    }

    show(kind: SearchKind): void {
        this.moved = null;
        this.store.update((state) => ({ ...state, kind }));
        this.publish();
    }

    // Moves the choice, around the ends.
    step(by: number): void {
        const { hits, selected } = get(this.store);
        if (hits.length > 0) this.choose((selected + by + hits.length) % hits.length);
    }

    choose(selected: number): void {
        const hit = get(this.store).hits[selected];
        this.moved = hit ? SearchManager.key(hit) : null;
        this.store.update((state) => ({ ...state, selected }));
    }

    chosen(): SearchHit | null {
        const { hits, selected } = get(this.store);
        return hits[selected] ?? null;
    }

    cleanup(): void {
        this.stops.forEach((stop) => stop());
        this.asked++;
    }

    private static key(hit: SearchHit): string {
        return `${hit.repo_id}\n${hit.path}`;
    }

    private hold(pool: Repo[]): void {
        this.pooled = pool;
        const key = pool.map((repo) => `${repo.id}${repo.missing ? "!" : ""}`).join("\n");
        const changed = this.pooledKey !== null && key !== this.pooledKey;
        this.pooledKey = key;
        if (changed) void this.search(get(this.store).query);
    }

    // A folder is of one notebook, so it goes when another choice is made.
    private view(chosen: Repo[]): void {
        const ids = chosen.map((repo) => repo.id);
        const same = ids.join("\n") === this.inView.join("\n");
        this.inView = ids;
        if (this.viewed && same) return;
        const other = ids.length !== 1 || ids[0] !== this.folder?.repoId;
        const left = this.viewed && other && this.folder !== null;
        if (left) this.folder = null;
        this.viewed = true;
        this.moved = null;
        this.publish();
        // The answer of that notebook holds the folder only.
        if (left) void this.search(get(this.store).query);
    }

    private take(answers: Map<string, SearchHit[]>, failed: Set<string>): void {
        this.answers = answers;
        this.failed = failed;
        this.moved = null;
        this.publish();
    }

    private publish(): void {
        this.store.update((state) => {
            // In the order of the notebooks, whatever order the answers came in.
            const lists = this.inView
                .filter((id) => this.answers.has(id))
                .map((id) => SearchManager.kept(this.answers.get(id)!, state.kind));
            const all = lists.flat();
            const hits = SearchManager.shared(lists);
            const moved = hits.findIndex((hit) => SearchManager.key(hit) === this.moved);
            const asked = state.query.trim() !== "";
            return {
                ...state,
                hits,
                matches: all.reduce((sum, hit) => sum + hit.matches, 0),
                // The count is of the notes that hold a match, so a name alone does not count.
                notes: all.filter((hit) => hit.kind === "Note" && hit.matches > 0).length,
                counts: Object.fromEntries(
                    [...this.answers]
                        .filter(([id]) => !this.failed.has(id))
                        .map(([id, found]) => [id, found.length]),
                ),
                selected: Math.max(moved, 0),
                answered: asked && this.inView.every((id) => this.answers.has(id)),
                failed: this.inView.filter((id) => this.failed.has(id)),
                broken: this.failed.size > 0 && this.inView.every((id) => this.failed.has(id)),
                folder: this.folder?.path ?? "",
            };
        });
    }

    private static kept(found: SearchHit[], kind: SearchKind): SearchHit[] {
        if (kind === "all") return found;
        return found.filter((hit) => (kind === "notes") === (hit.kind === "Note"));
    }

    // Each notebook gives its next hit in turn until the list is full, so that one with many
    // hits does not push the others out. Later notebooks go after the earlier ones.
    private static shared(lists: SearchHit[][]): SearchHit[] {
        const take = lists.map(() => 0);
        const longest = Math.max(0, ...lists.map((list) => list.length));
        let left = SearchManager.LIMIT;
        for (let row = 0; row < longest && left > 0; row++) {
            lists.forEach((list, index) => {
                if (row < list.length && left > 0) {
                    take[index]++;
                    left--;
                }
            });
        }
        const taken = lists.flatMap((list, index) => list.slice(0, take[index]));
        // As the list is drawn, so that the arrows move in its order.
        return SearchManager.GROUPS.flatMap((group) => taken.filter((hit) => hit.group === group));
    }
}
