import type { TabTarget } from "../shell/TabTarget";

// What a phone shows: the list of files, the inbox, a new idea, or the screen of one target.
// With `at`, the list was asked to show that file, and leads back.
export type PhonePlace =
    | { view: "files"; at?: { repoId: string; path: string } }
    | { view: "inbox" }
    | { view: "idea" }
    | { view: "screen"; target: TabTarget };
