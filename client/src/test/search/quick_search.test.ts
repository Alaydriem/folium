import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuickSearch } from "../../js/app/search/QuickSearch";
import type { SearchResponse } from "../../js/bindings";
import { FakeApi } from "../fake_api";

vi.mock("@charlesportwoodii/tauri-plugin-curia", () => ({ warn: vi.fn(async () => {}) }));

const answer = (paths: string[], notebooks: string[] = []): SearchResponse => ({
    hits: paths.map((path) => ({ repo_id: "shed", path }) as SearchResponse["hits"][number]),
    found: paths.length,
    matches: 0,
    notes: 0,
    notebooks,
    folders: [],
});

function made() {
    const api = new FakeApi();
    const search = vi.spyOn(api, "search").mockResolvedValue(answer([]));
    const quick = new QuickSearch(api, {
        repo_ids: ["shed"],
        folder: null,
        kinds: ["Note"],
        fields: ["Title"],
        from_path: null,
        limit: 0,
        moving: [],
    });
    const keys = () => {
        const now = get(quick.keys);
        return now && [...now];
    };
    return { search, quick, keys };
}

describe("a quick search", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.mocked(warn).mockClear();
    });
    afterEach(() => vi.useRealTimers());

    const after = async (done: Promise<void>) => {
        await vi.advanceTimersByTimeAsync(80);
        await done;
    };

    it("lets those who wait go on when the log does not take a failed search", async () => {
        const { search, quick } = made();
        search.mockRejectedValue(new Error("no index"));
        vi.mocked(warn).mockRejectedValueOnce(new Error("no log"));
        await after(quick.ask("spade"));
        expect(warn).toHaveBeenCalled();
    });

    it("gives null with no words, and asks nothing", async () => {
        const { search, quick, keys } = made();
        expect(keys()).toBeNull();
        await after(quick.ask("   "));
        expect(keys()).toBeNull();
        expect(search).not.toHaveBeenCalled();
    });

    it("waits after a key, and then asks once for the last words", async () => {
        const { search, quick } = made();
        const first = quick.ask("s");
        await vi.advanceTimersByTimeAsync(50);
        const second = quick.ask("sp");
        await vi.advanceTimersByTimeAsync(79);
        expect(search).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await Promise.all([first, second]);
        expect(search.mock.calls.map(([request]) => request.query)).toEqual(["sp"]);
    });

    it("gives the hits and notebooks in the order of the answer", async () => {
        const { search, quick, keys } = made();
        search.mockResolvedValue(answer(["b.md", "a.md"], ["barn"]));
        await after(quick.ask("a"));
        expect(keys()).toEqual(["shed\nb.md", "shed\na.md", "barn"]);
    });

    it("keeps the last list while asking, and drops it at once with no words", async () => {
        const { search, quick, keys } = made();
        search.mockResolvedValue(answer(["a.md"]));
        await after(quick.ask("a"));
        const next = quick.ask("ab");
        expect(keys()).toEqual(["shed\na.md"]);
        const cleared = quick.ask("");
        expect(keys()).toBeNull();
        await Promise.all([next, cleared]);
        expect(search).toHaveBeenCalledTimes(1);
    });

    it("drops a late answer", async () => {
        const { search, quick, keys } = made();
        let late = (_: SearchResponse) => {};
        search.mockImplementationOnce(() => new Promise((done) => (late = done)));
        search.mockResolvedValue(answer(["new.md"]));
        const old = quick.ask("o");
        await vi.advanceTimersByTimeAsync(80);
        await after(quick.ask("on"));
        late(answer(["old.md"]));
        await old;
        expect(keys()).toEqual(["shed\nnew.md"]);
    });

    it("keeps the last list when a search fails, and logs no words", async () => {
        const { search, quick, keys } = made();
        search.mockResolvedValueOnce(answer(["a.md"]));
        await after(quick.ask("a"));
        search.mockRejectedValue("secret words are wrong");
        await after(quick.ask("secret words"));
        expect(keys()).toEqual(["shed\na.md"]);
        expect(warn).toHaveBeenCalledWith("a search failed", { repo_id: "shed" });
        expect(JSON.stringify(vi.mocked(warn).mock.calls)).not.toContain("secret");
    });

    it("asks again for the same words, also in other notebooks", async () => {
        const { search, quick } = made();
        await after(quick.again());
        expect(search).not.toHaveBeenCalled();
        await after(quick.ask("a"));
        await after(quick.again());
        await after(quick.among(["shed", "barn"]));
        expect(search.mock.calls.map(([request]) => request.repo_ids)).toEqual([
            ["shed"],
            ["shed"],
            ["shed", "barn"],
        ]);
    });

    it("sets nothing after its end", async () => {
        const { search, quick, keys } = made();
        const asked = quick.ask("a");
        quick.cleanup();
        await after(asked);
        expect(search).not.toHaveBeenCalled();
        expect(keys()).toBeNull();
    });
});
