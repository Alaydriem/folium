import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { writable, type Readable, type Writable } from "svelte/store";
import type { SearchHit, SearchKind, SearchResponse } from "../../bindings";
import type { Api } from "../services/Api";
import { NewestQuestion } from "./NewestQuestion";

export type PickerChip = "all" | "notes" | "artifacts";

/** The list of the last answer, with what was asked for it. */
export interface PickerList {
    query: string;
    chip: PickerChip;
    limit: number;
    hits: SearchHit[];
    found: number;
}

export interface PickerView {
    // What stands in the field. The list can be that of earlier words for a moment.
    words: string;
    chip: PickerChip;
    // Null until the first answer.
    list: PickerList | null;
    // How many files each chip covers, once an empty query told.
    totals: Partial<Record<PickerChip, number>>;
    selected: number;
    failed: boolean;
}

/** A row that can be taken: a file of the list, or the note that the words would name. */
export type PickerRow = { kind: "hit"; hit: SearchHit } | { kind: "new"; name: string };

type Question = { query: string; chip: PickerChip; limit: number };

/** What the picker asks and holds. It knows nothing of how it is drawn. */
export class PickerManager {
    static readonly PAGE = 50;

    private static readonly KINDS: Record<PickerChip, SearchKind[]> = {
        all: ["Note", "Artifact"],
        notes: ["Note"],
        artifacts: ["Artifact"],
    };

    private readonly store: Writable<PickerView>;
    public readonly state: Readable<PickerView>;
    private view: PickerView;
    // What an Enter does when the answer for the typed words comes.
    private entered: ((row: PickerRow) => void) | null = null;
    private readonly questions = new NewestQuestion<Question, SearchResponse | null>(
        (question) => this.search(question),
        (question, answer) => this.take(question, answer),
    );

    constructor(
        private readonly api: Api,
        private readonly repoId: string,
        private readonly fromPath: string,
        chip: PickerChip,
        words: string,
    ) {
        this.view = { words, chip, list: null, totals: {}, selected: 0, failed: false };
        this.store = writable(this.view);
        this.state = { subscribe: this.store.subscribe };
        this.ask(PickerManager.PAGE);
    }

    // The name of the note that the list offers to make, or empty where it offers none.
    static offered(view: PickerView): string {
        return view.chip === "artifacts" ? "" : view.words.trim();
    }

    type(words: string): void {
        const same = words.trim() === this.view.words.trim();
        this.set({ words });
        if (same) return;
        this.entered = null;
        this.ask(PickerManager.PAGE);
    }

    choose(chip: PickerChip): void {
        if (chip === this.view.chip) return;
        this.set({ chip });
        this.entered = null;
        this.ask(PickerManager.PAGE);
    }

    // For the end of the list. Nothing is asked while other words or more rows are on their way.
    more(): void {
        const { list, words, chip } = this.view;
        if (!list || list.hits.length >= list.found) return;
        if (list.query !== words.trim() || list.chip !== chip) return;
        const wanted = this.questions.wanted;
        const limit = list.limit + PickerManager.PAGE;
        if (wanted?.query === list.query && wanted.chip === chip && wanted.limit === limit) return;
        this.ask(limit);
    }

    // Through the hits and then the new note, and round.
    step(by: number): void {
        const hits = this.view.list?.hits.length ?? 0;
        const rows = hits + (PickerManager.offered(this.view) ? 1 : 0);
        if (rows) this.set({ selected: (this.view.selected + by + rows) % rows });
    }

    // To the first row of the next group of hits, or of the one before, and round.
    group(by: 1 | -1): void {
        const hits = this.view.list?.hits ?? [];
        const starts = hits.flatMap((hit, at) => (hits[at - 1]?.group === hit.group ? [] : [at]));
        if (!starts.length) return;
        const { selected } = this.view;
        // The new note stands after the last group.
        const now =
            selected < hits.length
                ? starts.findLastIndex((start) => start <= selected)
                : by > 0
                  ? -1
                  : starts.length;
        this.set({ selected: starts[(now + by + starts.length) % starts.length] });
    }

    // Takes the selected row. A hit of older words is never taken: the answer for the typed
    // ones is waited for, and then its first row is taken.
    enter(take: (row: PickerRow) => void): void {
        if (!this.current()) {
            this.entered = take;
            if (this.view.failed && !this.questions.wanted) this.ask(PickerManager.PAGE);
            return;
        }
        const row = this.row(this.view.selected);
        if (row) take(row);
    }

    cleanup(): void {
        this.entered = null;
        this.questions.drop();
    }

    private current(): boolean {
        const { list, words, chip } = this.view;
        return list?.query === words.trim() && list.chip === chip;
    }

    private row(at: number): PickerRow | null {
        const hits = this.view.list?.hits ?? [];
        if (at < hits.length) return { kind: "hit", hit: hits[at] };
        const name = PickerManager.offered(this.view);
        return name ? { kind: "new", name } : null;
    }

    private ask(limit: number): void {
        const { words, chip } = this.view;
        this.questions.ask({ query: words.trim(), chip, limit });
    }

    private async search(question: Question): Promise<SearchResponse | null> {
        try {
            return await this.api.search({
                query: question.query,
                repo_ids: [this.repoId],
                folder: null,
                kinds: PickerManager.KINDS[question.chip],
                fields: ["Title", "Folder", "Text"],
                from_path: this.fromPath,
                limit: question.limit,
                moving: [],
            });
        } catch {
            // The error can name the words, so only the repo is logged.
            try {
                await warn("a search of the picker failed", { repo_id: this.repoId });
            } catch {
                // Nothing more can be said about it.
            }
            return null;
        }
    }

    private take(question: Question, answer: SearchResponse | null): void {
        // A failed question for more rows can be asked again.
        this.questions.drop();
        if (!answer) {
            this.entered = null;
            return this.set({ failed: true });
        }
        const before = this.view.list;
        const grown = before?.query === question.query && before.chip === question.chip;
        const totals = question.query
            ? this.view.totals
            : { ...this.view.totals, [question.chip]: answer.found };
        // The new note stays selected when more rows come before it.
        const last = grown && this.view.selected === before.hits.length;
        this.set({
            list: { ...question, hits: answer.hits, found: answer.found },
            totals,
            selected: last ? answer.hits.length : grown ? this.view.selected : 0,
            failed: false,
        });
        const take = this.entered;
        if (!take || !this.current()) return;
        this.entered = null;
        const first = this.row(0);
        if (first) take(first);
    }

    private set(part: Partial<PickerView>): void {
        this.view = { ...this.view, ...part };
        this.store.set(this.view);
    }
}
