import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import { TabManager } from "../../js/app/TabManager";
import { FlushRegistry } from "../../components/shell/FlushRegistry";
import { TabState } from "../../components/shell/TabState";
import { World } from "./world";

const REPO = "sample";
const note = (path: string) => ({ kind: "note" as const, repoId: REPO, path });

describe("tabs", () => {
    let flushes: FlushRegistry;
    let failures: ReturnType<typeof vi.fn<() => void>>;
    let tabs: TabManager;

    const make = () => new TabManager(flushes, failures);
    const paths = (manager = tabs) =>
        get(manager.state).tabs.map((tab) => TabState.target(tab)?.path);
    const active = () => TabState.target(tabs.activeTab())?.path;

    beforeEach(async () => {
        await World.clear();
        flushes = new FlushRegistry();
        failures = vi.fn<() => void>();
        tabs = make();
    });

    it("exchanges the place of the named tab, and leaves the chosen one chosen", async () => {
        await tabs.open(note("a.md"), { newTab: true });
        await tabs.open(note("b.md"), { newTab: true });
        const [first] = get(tabs.state).tabs;

        await tabs.exchange(first.id, note("c.md"));

        expect(paths()).toEqual(["c.md", "b.md"]);
        expect(active()).toBe("b.md");
    });

    it("exchanges nothing in a tab that is gone by then", async () => {
        await tabs.open(note("a.md"), { newTab: true });
        await tabs.open(note("b.md"), { newTab: true });
        const [first] = get(tabs.state).tabs;

        const closing = tabs.close(first.id);
        const exchanged = await tabs.exchange(first.id, note("c.md"));
        await closing;

        expect(exchanged).toBe(false);
        expect(paths()).toEqual(["b.md"]);
    });

    it("gives one tab when a target is opened twice", async () => {
        await tabs.open(note("a.md"), { newTab: true });
        await tabs.open(note("b.md"), { newTab: true });
        await tabs.open(note("a.md"), { newTab: true });
        expect(paths()).toEqual(["a.md", "b.md"]);
        expect(active()).toBe("a.md");
    });

    it("selects the neighbor when the active tab closes", async () => {
        for (const path of ["a.md", "b.md", "c.md"]) {
            await tabs.open(note(path), { newTab: true });
        }
        await tabs.select(get(tabs.state).tabs[1].id);
        await tabs.close(get(tabs.state).activeId!);
        expect(active()).toBe("c.md");
        await tabs.close(get(tabs.state).activeId!);
        expect(active()).toBe("a.md");
    });

    it("reopens the tab that closed last at its old place", async () => {
        await tabs.open(note("a.md"), { newTab: true });
        await tabs.open(note("b.md"), { newTab: true });
        await tabs.close(get(tabs.state).tabs[0].id);
        await tabs.reopen();
        expect(paths()).toEqual(["a.md", "b.md"]);
        expect(active()).toBe("a.md");
    });

    it("goes back and forward inside a tab", async () => {
        await tabs.open(note("a.md"));
        await tabs.open(note("b.md"));
        expect(paths()).toEqual(["b.md"]);
        await tabs.back();
        expect(active()).toBe("a.md");
        await tabs.forward();
        expect(active()).toBe("b.md");
    });

    it("brings the tabs back after a restart", async () => {
        await tabs.open(note("a.md"), { newTab: true });
        await tabs.open(note("b.md"), { newTab: true });
        await tabs.open(note("c.md"));
        await tabs.saved();
        const again = make();
        await again.restore();
        expect(paths(again)).toEqual(["a.md", "c.md"]);
        expect(TabState.target(again.activeTab())?.path).toBe("c.md");
        await again.back();
        expect(TabState.target(again.activeTab())?.path).toBe("b.md");
    });

    it("waits for the flush of a screen before the tab closes", async () => {
        await tabs.open(note("a.md"));
        const id = get(tabs.state).activeId!;
        let done: () => void = () => {};
        flushes.register(
            () => ({ tabId: id, repoId: REPO, path: "a.md" }),
            () => new Promise<void>((resolve) => (done = resolve)),
        );
        const closing = tabs.close(id);
        await new Promise((resolve) => setTimeout(resolve));
        expect(paths()).toEqual(["a.md"]);
        done();
        await closing;
        expect(paths()).toEqual([]);
    });

    it("keeps the tab and its place when the flush fails", async () => {
        await tabs.open(note("a.md"));
        const id = get(tabs.state).activeId!;
        flushes.register(
            () => ({ tabId: id, repoId: REPO, path: "a.md" }),
            () => Promise.reject(new Error("disk full")),
        );
        expect(await tabs.close(id)).toBe(false);
        await tabs.open(note("b.md"));
        expect(paths()).toEqual(["a.md"]);
        expect(failures).toHaveBeenCalled();
    });

    it("follows a renamed folder in every tab and its history", async () => {
        await tabs.open(note("Old/a.md"));
        await tabs.open(note("Old/b.md"));
        await tabs.rename(REPO, "Old", "New");
        expect(active()).toBe("New/b.md");
        await tabs.back();
        expect(active()).toBe("New/a.md");
    });

    it("fills an empty tab with the next target", async () => {
        await tabs.open(note("a.md"));
        await tabs.blank();
        expect(active()).toBeUndefined();
        await tabs.open(note("b.md"));
        expect(paths()).toEqual(["a.md", "b.md"]);
    });

    it("keeps only the tabs used last alive, and saves a screen before it goes", async () => {
        await tabs.open(note("0.md"));
        const first = get(tabs.state).activeId!;
        const flush = vi.fn(async () => {});
        flushes.register(() => ({ tabId: first, repoId: REPO, path: "0.md" }), flush);
        for (let index = 1; index <= TabManager.ALIVE; index += 1) {
            await tabs.open(note(`${index}.md`), { newTab: true });
        }
        expect(flush).toHaveBeenCalledOnce();
        expect(get(tabs.state).alive).not.toContain(first);
        expect(get(tabs.state).alive).toHaveLength(TabManager.ALIVE);
    });

    it("moves a tab to the place of another and keeps the chosen one", async () => {
        for (const path of ["a.md", "b.md", "c.md"]) {
            await tabs.open(note(path), { newTab: true });
        }
        const [a, , c] = get(tabs.state).tabs;
        await tabs.move(a.id, c.id);
        expect(paths()).toEqual(["b.md", "c.md", "a.md"]);
        await tabs.move(a.id, get(tabs.state).tabs[0].id);
        expect(paths()).toEqual(["a.md", "b.md", "c.md"]);
        expect(active()).toBe("c.md");
    });
});
