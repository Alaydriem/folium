import { get } from "svelte/store";
import { describe, expect, it } from "vitest";
import { SearchManager } from "../../js/app/SearchManager";
import type { SearchHit, SearchRequest, SearchResponse } from "../../js/bindings";
import { FakeApi } from "../fake_api";

const REPO = FakeApi.REPO_ID;

const hit = (path: string, extra: Partial<SearchHit> = {}): SearchHit => ({
    repo_id: REPO,
    path,
    title: path.slice(path.lastIndexOf("/") + 1).replace(/\.\w+$/, ""),
    kind: "Note",
    name_match: false,
    matches: 1,
    excerpt: "",
    at: null,
    ranges: [],
    ...extra,
});

/** Answers only when the test says so. */
class HeldApi extends FakeApi {
    readonly asked: { request: SearchRequest; answer: (hits: SearchHit[]) => void }[] = [];

    override search(request: SearchRequest): Promise<SearchResponse> {
        return new Promise((resolve) =>
            this.asked.push({
                request,
                answer: (hits) => resolve({ hits, matches: hits.length, notes: hits.length }),
            }),
        );
    }
}

describe("search", () => {
    const paths = (manager: SearchManager) => get(manager.state).hits.map((one) => one.path);

    it("drops an answer that arrives after the answer to a later query", async () => {
        const api = new HeldApi();
        const manager = new SearchManager(api, () => [REPO], REPO);
        const first = manager.search("a");
        const second = manager.search("ab");
        api.asked[1].answer([hit("new.md")]);
        api.asked[0].answer([hit("old.md")]);
        await Promise.all([first, second]);
        expect(paths(manager)).toEqual(["new.md"]);
    });

    it("drops the answer to a query that was cleared", async () => {
        const api = new HeldApi();
        const manager = new SearchManager(api, () => [REPO], REPO);
        const first = manager.search("a");
        await manager.search("");
        api.asked[0].answer([hit("old.md")]);
        await first;
        expect(paths(manager)).toEqual([]);
    });

    it("asks this repo, then every repo when the scope changes", async () => {
        const api = new HeldApi();
        const manager = new SearchManager(api, () => [REPO, "other"], REPO);
        void manager.search("a");
        void manager.scope("all");
        expect(api.asked.map((one) => one.request.repo_ids)).toEqual([[REPO], [REPO, "other"]]);
    });

    it("lists names first, keeps the kind and the folder, and counts what shows", async () => {
        const api = new HeldApi();
        const manager = new SearchManager(api, () => [REPO], REPO, "Beds");
        const done = manager.search("a");
        api.asked[0].answer([
            hit("Beds/text.md", { matches: 3 }),
            hit("Beds/name.md", { name_match: true, matches: 0 }),
            hit("Beds/page.html", { kind: "Artifact", matches: 0, name_match: true }),
            hit("Other/out.md", { matches: 5 }),
        ]);
        await done;
        expect(paths(manager)).toEqual(["Beds/name.md", "Beds/page.html", "Beds/text.md"]);
        manager.show("notes");
        expect(paths(manager)).toEqual(["Beds/name.md", "Beds/text.md"]);
        expect(get(manager.state)).toMatchObject({ matches: 3, notes: 1 });
        manager.show("artifacts");
        expect(paths(manager)).toEqual(["Beds/page.html"]);
    });

    it("moves the choice with the arrows, around the ends", async () => {
        const api = new HeldApi();
        const manager = new SearchManager(api, () => [REPO], REPO);
        const done = manager.search("a");
        api.asked[0].answer([hit("one.md"), hit("two.md")]);
        await done;
        manager.step(-1);
        expect(manager.chosen()?.path).toBe("two.md");
        manager.step(1);
        expect(manager.chosen()?.path).toBe("one.md");
    });
});
