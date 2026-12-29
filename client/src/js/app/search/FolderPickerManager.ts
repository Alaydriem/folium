import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { writable, type Readable, type Writable } from "svelte/store";
import type { FolderHit, TreeEntry } from "../../bindings";
import { FileActions } from "../FileActions";
import type { Api } from "../services/Api";
import { NewestQuestion } from "./NewestQuestion";

/** A row of the window "Move to...": a folder that is there, or one that the words would make. */
export type FolderChoice =
    | { kind: "folder"; section: "used" | "all" | "found"; folder: FolderHit }
    // `inside` is the deepest folder of the typed path that is there, or "" for none.
    | { kind: "new"; name: string; inside: string };

/** The list of the last answer, with the words that were asked for it. */
export interface FolderList {
    query: string;
    folders: FolderHit[];
    // The folders used last that the answer has.
    used: FolderHit[];
    // Every folder of the notebook, by its path in small letters.
    there: ReadonlyMap<string, string>;
}

export interface FolderView {
    // What stands in the field. The list can be that of earlier words for a moment.
    words: string;
    // Null until the first answer.
    list: FolderList | null;
    rows: FolderChoice[];
    selected: number;
    // How many folder rows are drawn.
    limit: number;
    failed: boolean;
}

/** What the window "Move to..." asks and holds. It knows nothing of how it is drawn. */
export class FolderPickerManager {
    static readonly PAGE = 50;
    private static readonly USED = 5;

    private readonly store: Writable<FolderView>;
    public readonly state: Readable<FolderView>;
    private view: FolderView = {
        words: "",
        list: null,
        rows: [],
        selected: 0,
        limit: FolderPickerManager.PAGE,
        failed: false,
    };
    // Read once for the window: it says whether a typed folder is there already, also one
    // that the search leaves out.
    private tree: Promise<ReadonlyMap<string, string>> | null = null;
    // What an Enter does when the answer for the typed words comes.
    private entered: ((row: FolderChoice) => void) | null = null;
    private readonly questions = new NewestQuestion<{ query: string }, FolderList | null>(
        (question) => this.search(question.query),
        (_, answer) => this.take(answer),
    );

    constructor(
        private readonly api: Api,
        private readonly repoId: string,
        // The paths that would move.
        private readonly moving: string[],
        private readonly used: () => Promise<string[]>,
    ) {
        this.store = writable(this.view);
        this.state = { subscribe: this.store.subscribe };
        this.questions.ask({ query: "" });
    }

    type(words: string): void {
        const same = words.trim() === this.view.words.trim();
        this.set({ words });
        if (same) return;
        this.entered = null;
        this.questions.ask({ query: words.trim() });
    }

    // For the end of the list.
    more(): void {
        const { rows, limit } = this.view;
        const folders = rows.filter((row) => row.kind === "folder").length;
        if (limit < folders) this.set({ limit: limit + FolderPickerManager.PAGE });
    }

    // Through the folders and then the new one, and round. A step to a folder that is not
    // drawn draws the list up to it.
    step(by: number): void {
        const { rows, selected, limit } = this.view;
        if (!rows.length) return;
        const next = (selected + by + rows.length) % rows.length;
        const page = FolderPickerManager.PAGE;
        const needed = rows[next].kind === "new" ? 0 : Math.ceil((next + 1) / page) * page;
        this.set({ selected: next, limit: Math.max(limit, needed) });
    }

    // Takes the selected row. A folder of older words is never taken: the answer for the
    // typed ones is waited for, and then its first row is taken.
    enter(take: (row: FolderChoice) => void): void {
        const { list, words, rows, selected, failed } = this.view;
        if (list?.query !== words.trim()) {
            this.entered = take;
            if (failed && !this.questions.wanted) this.questions.ask({ query: words.trim() });
            return;
        }
        if (rows[selected]) take(rows[selected]);
    }

    cleanup(): void {
        this.entered = null;
        this.questions.drop();
    }

    private async search(query: string): Promise<FolderList | null> {
        try {
            const [answer, tree, used] = await Promise.all([
                this.api.search({
                    query,
                    repo_ids: [this.repoId],
                    folder: null,
                    kinds: ["Folder"],
                    fields: [],
                    from_path: null,
                    limit: 0,
                    moving: this.moving,
                }),
                this.folders(),
                this.used(),
            ]);
            const found = new Map(answer.folders.map((folder) => [folder.path, folder]));
            return {
                query,
                folders: answer.folders,
                used: used
                    .flatMap((path) => found.get(path) ?? [])
                    .slice(0, FolderPickerManager.USED),
                there: tree,
            };
        } catch {
            // The error can name the words, so only the repo is logged.
            try {
                await warn("a search for folders failed", { repo_id: this.repoId });
            } catch {
                // Nothing more can be said about it.
            }
            return null;
        }
    }

    private folders(): Promise<ReadonlyMap<string, string>> {
        this.tree ??= this.api
            .listTree(this.repoId)
            .then(
                (entries: TreeEntry[]) =>
                    new Map(
                        entries
                            .filter((entry) => entry.kind === "Folder")
                            .map((entry) => [entry.path.toLowerCase(), entry.path]),
                    ),
            );
        return this.tree;
    }

    private take(answer: FolderList | null): void {
        this.questions.drop();
        if (!answer) {
            this.entered = null;
            // A tree that could not be read is read again.
            this.tree = null;
            return this.set({ failed: true });
        }
        this.set({ list: answer, selected: 0, limit: FolderPickerManager.PAGE, failed: false });
        const take = this.entered;
        if (!take || answer.query !== this.view.words.trim()) return;
        this.entered = null;
        if (this.view.rows[0]) take(this.view.rows[0]);
    }

    private rows(view: FolderView): FolderChoice[] {
        const { list } = view;
        if (!list) return [];
        const of = (section: "used" | "all" | "found", folders: FolderHit[]) =>
            folders.map((folder): FolderChoice => ({ kind: "folder", section, folder }));
        const found = list.query
            ? of("found", list.folders)
            : [...of("used", list.used), ...of("all", list.folders)];
        const made = this.offered(view.words, list.there);
        return made ? [...found, made] : found;
    }

    // The folder that the words would make. None where the typed path is a folder already,
    // or lies in what moves.
    private offered(words: string, there: ReadonlyMap<string, string>): FolderChoice | null {
        const names = words
            .split("/")
            .map((name) => name.trim())
            .filter((name) => name);
        const path = names.join("/").toLowerCase();
        if (!path || there.has(path)) return null;
        // A folder is not made inside what moves, also not in other letters.
        const moving = this.moving.map((one) => one.toLowerCase());
        if (FileActions.within(path, moving)) return null;
        let inside = "";
        for (let at = 1; at < names.length; at += 1) {
            const above = there.get(names.slice(0, at).join("/").toLowerCase());
            if (above === undefined) break;
            inside = above;
        }
        return { kind: "new", name: words.trim(), inside };
    }

    private set(part: Partial<FolderView>): void {
        const view = { ...this.view, ...part };
        this.view = { ...view, rows: this.rows(view) };
        this.store.set(this.view);
    }
}
