import type { EntryKind } from "../../js/bindings";

export interface LibraryView {
    query: string;
    sort: "changed" | "name";
    // "Text" shows the code files, which "all" does not hold.
    kind: "all" | Extract<EntryKind, "Artifact" | "Image" | "Pdf" | "Text">;
    // A folder of the sidebar. Empty for the whole repo.
    folder: string;
}
