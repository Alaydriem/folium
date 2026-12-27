import type { Island } from "./Island";

/** One note as the graph shows it, or one folder of the map. */
export interface SceneNode {
    path: string;
    title: string;
    folder: string;
    // The number of lines that show at this note.
    links: number;
    // The name of the token that colors the dot.
    color: string;
    radius: number;
    // Only for a folder of the map.
    island?: Island;
}
