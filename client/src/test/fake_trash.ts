import type { TrashItem } from "../js/bindings";
import type { FakeFile } from "./fake_file";

export interface FakeTrash {
    item: TrashItem;
    file: FakeFile;
}
