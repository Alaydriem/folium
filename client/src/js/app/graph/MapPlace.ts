/** A level of the folders and the island that is open in it. */
export interface MapPlace {
    level: string;
    open: string | null;
    // Keeps a level that the map skips on the way down.
    exact: boolean;
}
