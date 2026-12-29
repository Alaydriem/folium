import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { writable, type Readable, type Writable } from "svelte/store";
import type { SearchRequest } from "../../bindings";
import type { Api } from "../services/Api";

/**
 * The search of a list that filters while the person types. It tells which files and notebooks
 * the words find. The last answer stays until the next one comes.
 */
export class QuickSearch {
    // A question for each letter of a word would be of no use.
    static readonly WAIT_MS = 80;

    // Null without words: everything shows.
    private readonly store: Writable<Set<string> | null> = writable(null);
    public readonly keys: Readable<Set<string> | null> = { subscribe: this.store.subscribe };

    private query = "";
    private asked = 0;
    private found: string | null = null;
    // The words that the keys are of.
    private answered = "";
    private timer: ReturnType<typeof setTimeout> | undefined;
    // Those who wait for the answer to the newest question.
    private waiting: (() => void)[] = [];

    constructor(
        private readonly api: Api,
        private request: Omit<SearchRequest, "query">,
    ) {}

    ask(query: string): Promise<void> {
        this.query = query;
        return this.send();
    }

    // For a change of the files: the same words can now find other ones.
    again(): Promise<void> {
        return this.send();
    }

    among(repoIds: string[]): Promise<void> {
        this.request = { ...this.request, repo_ids: repoIds };
        return this.send();
    }

    /** Whether the keys are those of these words. */
    holds(query: string): boolean {
        return this.answered === query;
    }

    cleanup(): void {
        this.asked++;
        clearTimeout(this.timer);
        this.release();
    }

    // Settles with the answer to these words or to newer ones.
    private send(): Promise<void> {
        const mine = ++this.asked;
        clearTimeout(this.timer);
        if (!this.query.trim()) {
            this.found = null;
            this.answered = this.query;
            this.store.set(null);
            this.release();
            return Promise.resolve();
        }
        return new Promise((done) => {
            this.waiting.push(done);
            this.timer = setTimeout(async () => {
                await this.answer(mine);
                if (mine === this.asked) this.release();
            }, QuickSearch.WAIT_MS);
        });
    }

    private release(): void {
        this.waiting.splice(0).forEach((done) => done());
    }

    private async answer(mine: number): Promise<void> {
        const request = { ...this.request, query: this.query };
        try {
            const { hits, notebooks } = await this.api.search(request);
            if (mine !== this.asked) return;
            this.answered = request.query;
            const keys = [...hits.map((hit) => `${hit.repo_id}\n${hit.path}`), ...notebooks];
            // The same answer again must not make a list anew.
            const found = keys.join("\n\n");
            if (found === this.found) return;
            this.found = found;
            this.store.set(new Set(keys));
        } catch {
            if (mine !== this.asked) return;
            // The words can be words of a note, so they stay out of the log.
            // A log that does not take it must not leave those who wait hanging.
            try {
                await warn("a search failed", { repo_id: request.repo_ids.join(", ") });
            } catch {
                // Nothing more can be said about it.
            }
        }
    }
}
