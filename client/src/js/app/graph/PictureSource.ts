import type { Readable } from "svelte/store";
import type { QuickSearch } from "../search/QuickSearch";
import type { Crumb } from "./Crumb";
import type { GraphSummary } from "./GraphSummary";
import type { MapPlace } from "./MapPlace";
import type { Point } from "./Point";
import type { SceneLine } from "./SceneLine";
import type { SceneNode } from "./SceneNode";

/** What a graph pane reads and changes: one notebook, or several beside each other. */
export interface PictureSource {
    // Changes with each change of a note or of the layout.
    readonly scene: Readable<unknown>;
    readonly failed: Readable<boolean>;
    readonly loaded: Readable<boolean>;
    load(): Promise<void>;
    everything(): { nodes: SceneNode[]; lines: SceneLine[] };
    // A new search for notes of the picture by name or folder.
    finder(): QuickSearch;
    // The path in this picture of a key that its search gives.
    nodeOf(key: string): string;
    // The notebook of a note of the picture, and its path there.
    noteOf(path: string): { id: string; path: string };
    summary(): GraphSummary;
    crumbs(level: string, root: string): Crumb[];
    where(path: string): MapPlace | null;
    mapPlace(folder: string): MapPlace;
    placed(): Map<string, Point>;
    damagedCopy(): string | null;
    excerpt(path: string): Promise<string>;
    link(from: string, to: string): Promise<void>;
    linkable(from: string, to: string): boolean;
    // `of` is the note or folder of the map that the folder was chosen at.
    leaveOut(folder: string, of?: string): Promise<void>;
    showFolder(folder: string): Promise<void>;
    showUnlinked(shown: boolean): void;
    // The names of the notebooks, when the picture has more than one.
    notebooks(): string[];
    // The notebook of a note, when the picture has more than one.
    notebookOf(path: string): string;
}
