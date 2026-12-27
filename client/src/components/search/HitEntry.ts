import type { SearchHit, TreeEntry } from "../../js/bindings";

export class HitEntry {
    // A result as the file that the menus and the file actions take.
    static of(hit: SearchHit): TreeEntry {
        return {
            path: hit.path,
            name: hit.path.slice(hit.path.lastIndexOf("/") + 1),
            kind: hit.kind,
            modified_ms: 0,
            note_count: 0,
            ignored: false,
        };
    }
}
