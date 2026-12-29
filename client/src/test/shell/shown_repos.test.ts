import { get, writable, type Writable } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ShownRepos } from "../../js/app/ShownRepos";
import { AppStore } from "../../js/app/services/AppStore";
import type { Repo } from "../../js/bindings";

describe("shown notebooks", () => {
    const repo = (id: string) => ({ id, name: id }) as Repo;
    const ids = (shown: ShownRepos) => get(shown.shown).map((entry) => entry.id);
    const saved = async () => (await AppStore.load()).get<string[]>("hidden_repos");

    let list: Writable<Repo[]>;
    let shown: ShownRepos;

    beforeEach(async () => {
        await (await AppStore.load()).delete("hidden_repos");
        list = writable([repo("a"), repo("b"), repo("c")]);
        shown = new ShownRepos(list);
        await shown.start();
    });

    it("shows a new notebook", async () => {
        await shown.toggle("a");
        list.update((all) => [...all, repo("d")]);

        expect(ids(shown)).toEqual(["b", "c", "d"]);
        expect(shown.isShown("d")).toBe(true);
    });

    it("hides a notebook and saves that", async () => {
        await shown.toggle("b");

        expect(ids(shown)).toEqual(["a", "c"]);
        expect(shown.isShown("b")).toBe(false);
        expect(await saved()).toEqual(["b"]);

        await shown.toggle("b");

        expect(ids(shown)).toEqual(["a", "b", "c"]);
        expect(await saved()).toEqual([]);
    });

    it("reads the saved choice at the start", async () => {
        await shown.toggle("c");
        const next = new ShownRepos(list);
        await next.start();

        expect(ids(next)).toEqual(["a", "b"]);
    });

    it("shows only one, and then all", async () => {
        await shown.only("a");

        expect(ids(shown)).toEqual(["a"]);
        expect(await saved()).toEqual(["b", "c"]);

        await shown.showAll();

        expect(ids(shown)).toEqual(["a", "b", "c"]);
        expect(await saved()).toEqual([]);
    });

    it("drops a removed notebook from the saved list", async () => {
        await shown.only("a");
        list.set([repo("a"), repo("c")]);

        await expect.poll(saved).toEqual(["c"]);
    });

    it("keeps the saved list while the notebooks are not read yet", async () => {
        await shown.toggle("b");
        const later: Writable<Repo[]> = writable([]);
        const next = new ShownRepos(later);
        await next.start();
        later.set([repo("a"), repo("b")]);

        expect(ids(next)).toEqual(["a"]);
        expect(await saved()).toEqual(["b"]);
    });

    it("follows the click when the choice cannot be saved", async () => {
        const store = await AppStore.load();
        const save = vi.spyOn(store, "save").mockRejectedValueOnce(new Error("no disk"));

        await expect(shown.toggle("a")).resolves.toBeUndefined();

        expect(ids(shown)).toEqual(["b", "c"]);
        save.mockRestore();
    });

    it("saves the last of two quick clicks", async () => {
        await Promise.all([shown.toggle("a"), shown.toggle("b")]);

        expect(ids(shown)).toEqual(["c"]);
        expect(await saved()).toEqual(["a", "b"]);
    });
});
