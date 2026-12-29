import type { LibraryEntry } from "../../components/library/LibraryEntry";

// One card of the library, with the notebook that holds it.
export interface ShelfEntry {
    // Two notebooks can hold the same path.
    key: string;
    repoId: string;
    entry: LibraryEntry;
}
