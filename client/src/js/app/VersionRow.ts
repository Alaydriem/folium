import type { VersionPlace } from "../bindings";

/** One line of the list of versions. */
export interface VersionRow {
    key: string;
    // Null for the text on disk that no version holds.
    id: string | null;
    // The path that the note had in this version.
    path: string;
    atMs: number;
    device: string | null;
    lines: number;
    first: boolean;
    // The oldest version of a writing session. Null for a row of one version.
    since: VersionPlace | null;
    // It is the text that the note holds, so it cannot be brought back.
    now: boolean;
}
