import type { GraphLayout, LookData, Repo, SyncState } from "../js/bindings";
import type { FakeFile } from "./fake_file";
import type { FakeTrash } from "./fake_trash";

export interface FakeRepo {
    repo: Repo;
    files: Map<string, FakeFile>;
    folders: Set<string>;
    trash: FakeTrash[];
    layout: GraphLayout;
    look: LookData;
    sync: SyncState;
}
