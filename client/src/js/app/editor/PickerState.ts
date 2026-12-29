import type { SearchHit } from "../../bindings";

/** What the link picker shows. */
export interface PickerState {
    // Where the `[[` starts.
    from: number;
    // The words that the hits were found with.
    query: string;
    hits: SearchHit[];
    // How many the search found in all.
    found: number;
    // The selected row: a hit, then the new note, then the whole search.
    selected: number;
}
