import type { Link, SearchHit } from "../../bindings";

/** Where a link is written, in the form that opens a note at a match. */
export class LinkPlace {
    static hit(repoId: string, link: Link): SearchHit {
        const { raw, start } = link;
        return {
            repo_id: repoId,
            path: link.from_path,
            title: "",
            kind: "Note",
            group: "Text",
            matches: 1,
            excerpt: raw,
            at: start,
            ranges: [[0, raw.length]],
            modified_ms: 0,
            insert: null,
        };
    }
}
