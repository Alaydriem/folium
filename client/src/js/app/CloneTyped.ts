import type { RepoColor } from "../bindings";

/** What was typed into the clone form, without the token, which only the form holds. */
export interface CloneTyped {
    url: string;
    root: string;
    sync: boolean;
    // The id of the repo of a backup that this clone downloads.
    waiting?: string;
    // The name that is known before the clone says one.
    name?: string;
    color?: RepoColor;
    dye?: string | null;
    icon?: string | null;
}
