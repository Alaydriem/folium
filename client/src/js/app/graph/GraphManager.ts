import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get, writable, type Readable, type Writable } from "svelte/store";
import type { GraphData, GraphLayout, GraphLayoutChange, PlacedNode } from "../../bindings";
import type { LookManager } from "../LookManager";
import { QuickSearch } from "../search/QuickSearch";
import type { RepoLook } from "../RepoLook";
import type { Api } from "../services/Api";
import type { ApiEvents } from "../services/ApiEvents";
import type { Crumb } from "./Crumb";
import { FolderLevel } from "./FolderLevel";
import { GraphMap } from "./GraphMap";
import { GraphScene } from "./GraphScene";
import type { GraphSummary } from "./GraphSummary";
import { NoteExcerpt } from "./NoteExcerpt";
import type { PictureSource } from "./PictureSource";
import type { SceneNode } from "./SceneNode";
import type { Point } from "./Point";

/**
 * The graph of one repo: its notes and lines, and what the person did with the layout. Only
 * the changes go to the repo, so that places from another device stay.
 */
export class GraphManager implements PictureSource {
    readonly scene: Readable<GraphScene>;
    // True when the last read did not work.
    readonly failed: Readable<boolean>;
    // True after the first read that worked.
    readonly loaded: Readable<boolean>;

    #api: Api;
    #repoId: string;
    #looks: LookManager;
    #look: RepoLook | undefined;
    #data: GraphData = { nodes: [], edges: [] };
    #layout: GraphLayout = { placed: [], left_out: [], damaged_copy: null };
    #unlinkedShown = false;
    #current: GraphScene;
    #everything: GraphScene | null = null;
    #scene: Writable<GraphScene>;
    #failed: Writable<boolean> = writable(false);
    #loaded: Writable<boolean> = writable(false);
    #reads = 0;

    constructor(api: Api, repoId: string, looks: LookManager) {
        this.#api = api;
        this.#repoId = repoId;
        this.#looks = looks;
        this.#current = new GraphScene(this.#data, [], false);
        this.#scene = writable(this.#current);
        this.scene = { subscribe: this.#scene.subscribe };
        this.failed = { subscribe: this.#failed.subscribe };
        this.loaded = { subscribe: this.#loaded.subscribe };
    }

    async load(): Promise<void> {
        const read = ++this.#reads;
        try {
            const [data, layout] = await Promise.all([
                this.#api.getGraph(this.#repoId),
                this.#api.getGraphLayout(this.#repoId),
            ]);
            // A later read has newer notes.
            if (read !== this.#reads) return;
            this.#data = data;
            this.#layout = layout;
            this.#failed.set(false);
            this.#publish();
            this.#loaded.set(true);
        } catch (error) {
            if (read !== this.#reads) return;
            this.#failed.set(true);
            await warn("could not load the graph", {
                repo_id: this.#repoId,
                error: String(error),
            });
        }
    }

    // Loads now and again after each change in the repo. The result stops that.
    watch(events: ApiEvents): () => void {
        let stop: (() => void) | null = null;
        let gone = false;
        void this.load();
        void this.#looks.load(this.#repoId);
        const unlook = this.#looks.looks.subscribe((looks) => {
            if (looks[this.#repoId] !== this.#look) this.#publish();
        });
        void events
            .onRepoChanged((changed) => {
                if (changed.repo_id === this.#repoId) void this.load();
            })
            .then((unlisten) => {
                if (gone) unlisten();
                else stop = unlisten;
            });
        return () => {
            gone = true;
            unlook();
            stop?.();
        };
    }

    current(): GraphScene {
        return this.#current;
    }

    // Also the notes with no links. Only the left-out folders are missing.
    everything(): GraphScene {
        this.#everything ??= new GraphScene(this.#data, this.#layout.left_out, true, this.#look);
        return this.#everything;
    }

    // With other ids it asks those notebooks too, for a picture of several.
    finder(repoIds: string[] = [this.#repoId]): QuickSearch {
        return new QuickSearch(this.#api, {
            repo_ids: repoIds,
            folder: null,
            kinds: ["Note"],
            fields: ["Title", "Folder"],
            from_path: null,
            limit: 0,
            moving: [],
        });
    }

    noteOf(path: string): { id: string; path: string } {
        return { id: this.#repoId, path };
    }

    nodeOf(key: string): string {
        return key.slice(key.indexOf("\n") + 1);
    }

    // `before` is the map that shows now: what is on both stays where it is.
    map(level: string, open: string | null, before: GraphMap | null, exact = false): GraphMap {
        const scene = this.everything();
        return new GraphMap(scene, level, open, this.placed(), before, this.#look, exact);
    }

    // Where the map shows a note: where its folder shows. Null for a note that the map has not.
    where(path: string): { level: string; open: string | null; exact: boolean } | null {
        const note = this.everything().nodes.find((node) => node.path === path);
        return note ? this.mapPlace(note.folder) : null;
    }

    // Where the map shows a folder: as its level when it has folders in it, and else open in the
    // level above it.
    mapPlace(folder: string): { level: string; open: string | null; exact: boolean } {
        const { nodes } = this.everything();
        const inside = nodes.filter((node) => GraphScene.isUnder(node.folder, [folder]));
        if (new FolderLevel(inside, folder).folders.size > 0) {
            return { level: folder, open: null, exact: false };
        }
        let level = folder;
        do level = level.slice(0, Math.max(0, level.lastIndexOf("/")));
        while (level && new FolderLevel(nodes, level).folder !== level);
        const island = inside[0] && new FolderLevel(nodes, level, true).folderOf(inside[0]);
        return { level, open: island ? `${island}/` : null, exact: true };
    }

    // The way from the whole repo to a level.
    crumbs(level: string, root: string): Crumb[] {
        const { nodes } = this.everything();
        const names = level ? level.split("/") : [];
        return ["", ...names].map((name, index) => {
            const folder = names.slice(0, index).join("/");
            const shows = new FolderLevel(nodes, folder).folder === folder;
            return { folder, name: name || root, shows };
        });
    }

    placed(): Map<string, Point> {
        return new Map(this.#layout.placed.map(({ path, x, y }) => [path, { x, y }]));
    }

    damagedCopy(): string | null {
        return this.#layout.damaged_copy;
    }

    summary(): GraphSummary {
        return {
            notes: this.#current.nodes.length,
            links: this.#current.lines.length,
            unlinked: this.#current.unlinked,
            unlinkedShown: this.#unlinkedShown,
            folders: this.#current.palette.rows(),
            leftOut: this.#layout.left_out.map((folder) => ({
                folder,
                count: this.#data.nodes.filter((node) => GraphScene.isUnder(node.folder, [folder]))
                    .length,
            })),
        };
    }

    showUnlinked(shown: boolean): void {
        this.#unlinkedShown = shown;
        this.#publish();
    }

    async place(path: string, x: number, y: number): Promise<void> {
        await this.placeAll([{ path, x, y }]);
    }

    async placeAll(nodes: PlacedNode[]): Promise<void> {
        const paths = new Set(nodes.map((node) => node.path));
        const placed = this.#layout.placed.filter((node) => !paths.has(node.path));
        this.#layout = { ...this.#layout, placed: [...placed, ...nodes] };
        this.#publish();
        await this.#send({ placed: nodes });
    }

    async release(path: string): Promise<void> {
        await this.releaseAll([path]);
    }

    async releaseAll(released: string[]): Promise<void> {
        const placed = this.#layout.placed.filter((node) => !released.includes(node.path));
        this.#layout = { ...this.#layout, placed };
        this.#publish();
        await this.#send({ released });
    }

    async leaveOut(folder: string): Promise<void> {
        if (folder === "" || this.#layout.left_out.includes(folder)) return;
        this.#layout = { ...this.#layout, left_out: [...this.#layout.left_out, folder] };
        this.#publish();
        await this.#send({ left_out: [folder] });
    }

    async showFolder(folder: string): Promise<void> {
        const left = this.#layout.left_out.filter((out) => out !== folder);
        this.#layout = { ...this.#layout, left_out: left };
        this.#publish();
        await this.#send({ shown: [folder] });
    }

    linkable(): boolean {
        return true;
    }

    notebooks(): string[] {
        return [];
    }

    // One notebook needs no name beside its notes.
    notebookOf(): string {
        return "";
    }

    // The first words of a note. Empty when it cannot be read.
    async excerpt(path: string): Promise<string> {
        try {
            return NoteExcerpt.of((await this.#api.openDocument(this.#repoId, path)).text);
        } catch {
            await warn("could not read a note for its card", { repo_id: this.#repoId });
            return "";
        }
    }

    async link(from: string, to: string): Promise<void> {
        await this.#api.appendLink(this.#repoId, from, to);
        await this.load();
    }

    // The picture keeps the change when the save fails, and the log says why.
    async #send(change: Partial<GraphLayoutChange>): Promise<void> {
        try {
            await this.#api.setGraphLayout(this.#repoId, {
                placed: [],
                released: [],
                left_out: [],
                shown: [],
                ...change,
            });
        } catch (error) {
            await warn("could not save the graph layout", {
                repo_id: this.#repoId,
                error: String(error),
            });
        }
    }

    #publish(): void {
        this.#look = get(this.#looks.looks)[this.#repoId];
        this.#everything = null;
        this.#current = new GraphScene(
            this.#data,
            this.#layout.left_out,
            this.#unlinkedShown,
            this.#look,
        );
        this.#scene.set(this.#current);
    }
}
