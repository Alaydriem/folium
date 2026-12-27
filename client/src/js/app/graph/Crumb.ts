/** One folder on the way to the level that the map shows. */
export interface Crumb {
    folder: string;
    name: string;
    // False for a folder that the map skips on the way down, because it holds one folder only.
    shows: boolean;
}
