import type { EntryKind } from "../../js/bindings";

export interface LibraryView {
    query: string;
    sort: "changed" | "name";
    kind: "all" | Extract<EntryKind, "Artifact" | "Image" | "Pdf">;
    // A folder of the sidebar. Empty for the whole repo.
    folder: string;
}
