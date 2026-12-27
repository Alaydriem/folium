import type { TabTarget } from "../shell/TabTarget";

// What a phone shows: the files of the repo, one folder, the inbox, a new idea, or the screen
// of one target.
export type PhonePlace =
    | { view: "files" }
    | { view: "folder"; repoId: string; path: string }
    | { view: "inbox" }
    | { view: "idea" }
    | { view: "screen"; target: TabTarget };
