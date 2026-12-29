import type { LibraryEntry } from "../../components/library/LibraryEntry";
import type { LibraryRow } from "../../components/library/LibraryRow";
import type { ArtifactItem } from "../bindings";
import type { LibraryManager } from "./LibraryManager";

// What the shelf keeps of one notebook.
export interface Held {
    manager: LibraryManager;
    entries: LibraryEntry[];
    items: ArtifactItem[];
    rows: LibraryRow[];
    state: "loading" | "ready" | "failed";
    stops: (() => void)[];
}
