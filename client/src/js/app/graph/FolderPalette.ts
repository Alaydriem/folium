import type { GraphNode } from "../../bindings";
import type { RepoLook } from "../RepoLook";
import type { FolderRow } from "./FolderRow";

/**
 * The color of each note: that of the nearest colored folder. A note with none gets the color of
 * its top folder below the folder that all notes are in, so that the graph never has one color
 * only: first a color that no folder is set to. All notes decide the colors, so that leaving a
 * folder out changes none.
 */
export class FolderPalette {
    static readonly OWN = [
        "--color-leaf",
        "--color-sun",
        "--color-water",
        "--color-clay",
        "--color-plum",
    ];
    static readonly OTHER = "--color-quiet";

    readonly #colors = new Map<string, string>();
    readonly #counts = new Map<string, number>();
    readonly #shown: GraphNode[];
    readonly #shared: number;

    constructor(
        all: GraphNode[],
        shown: GraphNode[],
        private readonly look?: RepoLook,
    ) {
        this.#shown = shown;
        this.#shared = FolderPalette.#depth(all);
        for (const node of all) {
            const top = FolderPalette.top(node.folder);
            this.#counts.set(top, (this.#counts.get(top) ?? 0) + 1);
        }
        const sizes = new Map<string, number>();
        const chosen = new Set<string>();
        for (const node of all) {
            const own = this.look?.folderOf(node.folder).color;
            if (own) chosen.add(`--color-${own.toLowerCase()}`);
            const group = this.#group(node.folder);
            if (group && !own) sizes.set(group, (sizes.get(group) ?? 0) + 1);
        }
        const { OWN } = FolderPalette;
        const free = OWN.filter((color) => !chosen.has(color));
        const order = [...free, ...OWN.filter((color) => chosen.has(color))];
        // The largest first, so that a new folder takes the last color and changes no other.
        FolderPalette.#largest(sizes).forEach((folder, index) => {
            this.#colors.set(folder, order[index % order.length]);
        });
    }

    static #largest(sizes: Map<string, number>): string[] {
        return [...sizes.keys()].sort(
            (a, b) => (sizes.get(b) ?? 0) - (sizes.get(a) ?? 0) || (a < b ? -1 : 1),
        );
    }

    static top(folder: string): string {
        return folder.split("/")[0];
    }

    // The number of folder names that the paths of all notes start with.
    static #depth(nodes: GraphNode[]): number {
        let shared: string[] | null = null;
        for (const node of nodes) {
            const names: string[] = node.folder ? node.folder.split("/") : [];
            shared ??= names;
            const differs = shared.findIndex((name, at) => names[at] !== name);
            if (differs >= 0) shared = shared.slice(0, differs);
        }
        return shared?.length ?? 0;
    }

    color(folder: string): string {
        const chosen = this.look?.folderOf(folder).color;
        if (chosen) return `--color-${chosen.toLowerCase()}`;
        return this.#colors.get(this.#group(folder)) ?? FolderPalette.OTHER;
    }

    // Each top folder, the largest first.
    folders(): string[] {
        return FolderPalette.#largest(this.#counts);
    }

    // One row for each folder that gives a color to a shown note, the largest first. The last row
    // is for the notes that no folder gives a color.
    rows(): FolderRow[] {
        const rows = new Map<string, FolderRow>();
        for (const node of this.#shown) {
            const folder = this.look?.colorFolder(node.folder) ?? this.#group(node.folder);
            const row = rows.get(folder);
            if (row) row.count += 1;
            else rows.set(folder, { folder, color: this.color(node.folder), count: 1 });
        }
        return [...rows.values()].sort(
            (a, b) =>
                Number(a.folder === "") - Number(b.folder === "") ||
                b.count - a.count ||
                (a.folder < b.folder ? -1 : 1),
        );
    }

    // Empty for a note that is directly in the folder that all notes are in.
    #group(folder: string): string {
        const names = folder ? folder.split("/") : [];
        return names.length > this.#shared ? names.slice(0, this.#shared + 1).join("/") : "";
    }
}
