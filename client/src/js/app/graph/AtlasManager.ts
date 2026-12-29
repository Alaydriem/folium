import { derived, type Readable } from "svelte/store";
import type { QuickSearch } from "../search/QuickSearch";
import { AtlasKey } from "./AtlasKey";
import type { AtlasPart } from "./AtlasPart";
import { AtlasScene } from "./AtlasScene";
import type { Crumb } from "./Crumb";
import type { GraphSummary } from "./GraphSummary";
import type { MapPlace } from "./MapPlace";
import type { PictureSource } from "./PictureSource";
import type { Point } from "./Point";
import type { SceneLine } from "./SceneLine";
import type { SceneNode } from "./SceneNode";

/**
 * The graphs of several notebooks as one. Each path is a key with its notebook, so that each
 * change goes to the notebook that it is in, and no line joins two of them.
 */
export class AtlasManager implements PictureSource {
    readonly scene: Readable<number>;
    // True when no notebook could be read.
    readonly failed: Readable<boolean>;
    // True when each notebook is read or failed.
    readonly loaded: Readable<boolean>;
    // The names of the notebooks whose graph could not be read.
    readonly broken: Readable<string[]>;

    constructor(readonly parts: AtlasPart[]) {
        let changes = 0;
        this.scene = derived(
            parts.map((part) => part.manager.scene),
            () => ++changes,
        );
        const failed = derived(
            parts.map((part) => part.manager.failed),
            (all) => all,
        );
        const loaded = derived(
            parts.map((part) => part.manager.loaded),
            (all) => all,
        );
        this.broken = derived(failed, ($failed) =>
            parts.filter((_, at) => $failed[at]).map((part) => part.name),
        );
        this.failed = derived(failed, ($failed) => $failed.length > 0 && $failed.every(Boolean));
        this.loaded = derived([loaded, failed], ([$loaded, $failed]) =>
            $loaded.every((one, at) => one || $failed[at]),
        );
    }

    notebooks(): string[] {
        return this.parts.map((part) => part.name);
    }

    async load(): Promise<void> {
        await Promise.all(this.parts.map((part) => part.manager.load()));
    }

    everything(): { nodes: SceneNode[]; lines: SceneLine[] } {
        const scenes = this.parts.map(({ id, manager }) => ({ id, scene: manager.everything() }));
        return {
            nodes: scenes.flatMap(({ id, scene }) =>
                scene.nodes.map((node) => AtlasScene.node(id, node)),
            ),
            lines: scenes.flatMap(({ id, scene }) =>
                scene.lines.map((line) => AtlasScene.line(id, line)),
            ),
        };
    }

    finder(): QuickSearch {
        return this.parts[0].manager.finder(this.parts.map((part) => part.id));
    }

    // The paths of this picture are the keys of the search.
    nodeOf(key: string): string {
        return key;
    }

    noteOf(key: string): { id: string; path: string } {
        return AtlasKey.split(key);
    }

    // The folder colors are on the name of each notebook, so the rows here are empty.
    summary(): GraphSummary {
        const all = this.parts.map((part) => ({ ...part, summary: part.manager.summary() }));
        const sum = (of: (summary: GraphSummary) => number) =>
            all.reduce((total, one) => total + of(one.summary), 0);
        return {
            notes: sum((one) => one.notes),
            links: sum((one) => one.links),
            unlinked: sum((one) => one.unlinked),
            unlinkedShown: all.some((one) => one.summary.unlinkedShown),
            folders: [],
            leftOut: all.flatMap(({ id, name, summary }) =>
                summary.leftOut.map((out) => ({
                    folder: AtlasKey.of(id, out.folder),
                    label: `${name}: ${out.folder}`,
                    count: out.count,
                })),
            ),
        };
    }

    // The map of several notebooks has no path of folders: a step inside takes one notebook.
    crumbs(): Crumb[] {
        return [];
    }

    where(key: string): MapPlace | null {
        const { id, path } = AtlasKey.split(key);
        const place = this.#part(id)?.manager.where(path);
        return place ? AtlasManager.#keyed(id, place) : null;
    }

    mapPlace(key: string): MapPlace {
        const { id, path } = AtlasKey.split(key);
        const place = this.#part(id)?.manager.mapPlace(path);
        return place ? AtlasManager.#keyed(id, place) : { level: "", open: null, exact: false };
    }

    placed(): Map<string, Point> {
        return new Map(
            this.parts.flatMap(({ id, manager }) =>
                [...manager.placed()].map(([path, at]): [string, Point] => [
                    AtlasKey.of(id, path),
                    at,
                ]),
            ),
        );
    }

    damagedCopy(): string | null {
        return this.parts.map((part) => part.manager.damagedCopy()).find(Boolean) ?? null;
    }

    async excerpt(key: string): Promise<string> {
        const { id, path } = AtlasKey.split(key);
        return (await this.#part(id)?.manager.excerpt(path)) ?? "";
    }

    linkable(from: string, to: string): boolean {
        return AtlasKey.split(from).id === AtlasKey.split(to).id;
    }

    async link(from: string, to: string): Promise<void> {
        if (!this.linkable(from, to)) return;
        const { id, path } = AtlasKey.split(from);
        await this.#part(id)?.manager.link(path, AtlasKey.split(to).path);
    }

    async leaveOut(folder: string, of = folder): Promise<void> {
        const { id } = AtlasKey.split(of);
        await this.#part(id)?.manager.leaveOut(of === folder ? AtlasKey.split(of).path : folder);
    }

    async showFolder(key: string): Promise<void> {
        const { id, path } = AtlasKey.split(key);
        await this.#part(id)?.manager.showFolder(path);
    }

    showUnlinked(shown: boolean): void {
        this.parts.forEach((part) => part.manager.showUnlinked(shown));
    }

    notebookOf(key: string): string {
        return this.#part(AtlasKey.split(key).id)?.name ?? "";
    }

    #part(id: string): AtlasPart | undefined {
        return this.parts.find((part) => part.id === id);
    }

    static #keyed(id: string, place: MapPlace): MapPlace {
        return { ...place, open: place.open === null ? null : AtlasKey.of(id, place.open) };
    }
}
