import { get, readable } from "svelte/store";
import { describe, expect, it } from "vitest";
import { SearchManager } from "../../js/app/SearchManager";
import type { Repo, SearchHit, SearchRequest, SearchResponse } from "../../js/bindings";
import { FakeApi } from "../fake_api";

const REPO = FakeApi.REPO_ID;

const hit = (path: string, extra: Partial<SearchHit> = {}): SearchHit => ({
    repo_id: REPO,
    path,
    title: path.slice(path.lastIndexOf("/") + 1).replace(/\.\w+$/, ""),
    kind: "Note",
    group: "Text",
    matches: 1,
    excerpt: "",
    at: null,
    ranges: [],
    modified_ms: 0,
    insert: null,
    ...extra,
});

/** Answers only when the test says so. */
class HeldApi extends FakeApi {
    readonly asked: { request: SearchRequest; answer: (hits: SearchHit[]) => void }[] = [];

    override search(request: SearchRequest): Promise<SearchResponse> {
        return new Promise((resolve) =>
            this.asked.push({
                request,
                answer: (hits) => {
                    const count = hits.length;
                    resolve({
                        hits,
                        found: count,
                        matches: count,
                        notes: count,
                        notebooks: [],
                        folders: [],
                    });
                },
            }),
        );
    }
}

describe("search", () => {
    const one = readable([{ id: REPO, missing: false } as Repo]);
    const make = (api: HeldApi, folder = "") =>
        new SearchManager(api, one, one, one, folder ? { repoId: REPO, path: folder } : null);
    const paths = (manager: SearchManager) => get(manager.state).hits.map((one) => one.path);

    it("drops an answer that arrives after the answer to a later query", async () => {
        const api = new HeldApi();
        const manager = make(api);
        const first = manager.search("a");
        const second = manager.search("ab");
        api.asked[1].answer([hit("new.md")]);
        api.asked[0].answer([hit("old.md")]);
        await Promise.all([first, second]);
        expect(paths(manager)).toEqual(["new.md"]);
    });

    it("drops the answer to a query that was cleared", async () => {
        const api = new HeldApi();
        const manager = make(api);
        const first = manager.search("a");
        await manager.search("");
        api.asked[0].answer([hit("old.md")]);
        await first;
        expect(paths(manager)).toEqual([]);
    });

    it("keeps the order of the module, keeps the kind, and counts what shows", async () => {
        const api = new HeldApi();
        const manager = make(api);
        const done = manager.search("a");
        api.asked[0].answer([
            hit("Beds/zinc.md", { group: "Name", matches: 0 }),
            hit("Beds/page.html", { group: "Name", kind: "Artifact", matches: 0 }),
            hit("Beds/ash.md", { group: "Name", matches: 0 }),
            hit("Beds/text.md", { matches: 3 }),
            hit("Beds/below.md", { group: "Folder", matches: 0 }),
        ]);
        await done;
        expect(paths(manager)).toEqual([
            "Beds/zinc.md",
            "Beds/page.html",
            "Beds/ash.md",
            "Beds/text.md",
            "Beds/below.md",
        ]);
        manager.show("notes");
        expect(paths(manager)).toEqual([
            "Beds/zinc.md",
            "Beds/ash.md",
            "Beds/text.md",
            "Beds/below.md",
        ]);
        expect(get(manager.state)).toMatchObject({ matches: 3, notes: 1 });
        manager.show("artifacts");
        expect(paths(manager)).toEqual(["Beds/page.html"]);
    });

    it("asks for titles only when that is chosen, and drops the wider answer", async () => {
        const api = new HeldApi();
        const manager = make(api);
        const wide = manager.search("a");
        expect(api.asked[0].request.fields).toEqual(["Title", "Folder", "Text"]);
        manager.titlesOnly(true);
        expect(api.asked[1].request).toMatchObject({ query: "a", fields: ["Title"] });
        expect(get(manager.state).titlesOnly).toBe(true);
        api.asked[1].answer([hit("title.md")]);
        api.asked[0].answer([hit("text.md")]);
        await wide;
        expect(paths(manager)).toEqual(["title.md"]);
        void manager.search("ab");
        expect(api.asked[2].request.fields).toEqual(["Title"]);
        manager.titlesOnly(false);
        expect(api.asked[3].request.fields).toEqual(["Title", "Folder", "Text"]);
    });

    it("asks nothing for an empty query", () => {
        const api = new HeldApi();
        const manager = make(api);
        manager.titlesOnly(true);
        void manager.search("  ");
        expect(api.asked).toHaveLength(0);
    });

    it("asks for the folder that the search is kept inside", () => {
        const api = new HeldApi();
        void make(api, "Beds").search("a");
        expect(api.asked[0].request.folder).toBe("Beds");
    });

    it("moves the choice with the arrows, around the ends", async () => {
        const api = new HeldApi();
        const manager = make(api);
        const done = manager.search("a");
        api.asked[0].answer([hit("one.md"), hit("two.md")]);
        await done;
        manager.step(-1);
        expect(manager.chosen()?.path).toBe("two.md");
        manager.step(1);
        expect(manager.chosen()?.path).toBe("one.md");
    });
});
