/** One note or file that a note links to. */
export interface NoteTarget {
    key: string;
    name: string;
    // Null when nothing in the repo has this name.
    path: string | null;
    kind: "note" | "artifact" | "image" | "video" | "sound" | "pdf" | "other";
    // The first link to it, as it is written.
    raw: string;
}
