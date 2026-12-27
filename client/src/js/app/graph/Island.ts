/** What a folder of the map adds to a dot. */
export interface Island {
    // The notes in the folder, at all levels below it.
    count: number;
    // An open island is a ring around its notes. A closed one is one bubble.
    open: boolean;
    // True when the folder has folders in it, so that a click goes inside.
    deep: boolean;
}
