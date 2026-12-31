import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import { TabManager } from "../../js/app/TabManager";
import { AppStore } from "../../js/app/services/AppStore";
import { FlushRegistry } from "../../components/shell/FlushRegistry";
import { TabState } from "../../components/shell/TabState";
import { World } from "./world";

const REPO = "sample";
const note = (path: string, repoId = REPO) => ({ kind: "note" as const, repoId, path });

describe("two tabs side by side", () => {
    let flushes: FlushRegistry;
    let failures: ReturnType<typeof vi.fn<() => void>>;
    let tabs: TabManager;

    const make = () => new TabManager(flushes, failures);
    const all = (manager = tabs) => get(manager.state).tabs;
    const path = (id: string | null, manager = tabs) =>
        TabState.target(all(manager).find((tab) => tab.id === id))?.path;
    const id = (of: string) => all().find((tab) => TabState.target(tab)?.path === of)!.id;
    const active = (manager = tabs) => TabState.target(manager.activeTab())?.path;
    const sides = (manager = tabs) => {
        const { split } = get(manager.state);
        return split && [path(split.left, manager), path(split.right, manager)];
    };
    const open = async (...names: string[]) => {
        for (const name of names) await tabs.open(note(name), { newTab: true });
    };
    // b.md on the left, c.md on the right and in use, a.md outside the pair.
    const paired = async () => {
        await open("a.md", "c.md", "b.md");
        await tabs.beside(note("c.md"));
    };

    beforeEach(async () => {
        await World.clear();
        flushes = new FlushRegistry();
        failures = vi.fn<() => void>();
        tabs = make();
    });

    describe("by a drag", () => {
        const file = (of: string) => tabs.dragBeside(id(of), "right");

        it.each([
            ["right", ["b.md", "c.md"]],
            ["left", ["c.md", "b.md"]],
        ] as const)("puts the tab in use %s, with the tab before it beside", async (side, pair) => {
            await open("a.md", "b.md", "c.md");
            await tabs.dragBeside(id("c.md"), side);
            expect(sides()).toEqual(pair);
            expect(active()).toBe("c.md");
        });

        it("takes the tab after the one in use when none is before it", async () => {
            await open("a.md", "b.md", "c.md");
            await tabs.select(id("a.md"));
            await file("a.md");
            expect(sides()).toEqual(["b.md", "a.md"]);
            expect(active()).toBe("a.md");
        });

        it("passes over a neighbor with the same file", async () => {
            await open("a.md", "b.md");
            await tabs.open(note("b.md"), { copy: true, newTab: true });
            await tabs.dragBeside(tabs.activeTab()!.id, "right");
            expect(sides()).toEqual(["a.md", "b.md"]);
        });

        it.each([
            ["the only tab", 1],
            ["a tab with only copies of its file", 2],
        ])("uses a new empty tab beside %s", async (_name, count) => {
            await open("a.md");
            if (count === 2) await tabs.open(note("a.md"), { copy: true, newTab: true });
            const dragged = tabs.activeTab()!.id;

            await tabs.dragBeside(dragged, "left");

            const { split, activeId } = get(tabs.state);
            expect(all()).toHaveLength(count + 1);
            expect(split!.left).toBe(dragged);
            expect(split!.right).toBe(activeId);
            expect(active()).toBeUndefined();
        });

        it("puts a second tab of the file in use on the side", async () => {
            await open("a.md", "b.md");
            const first = tabs.activeTab()!.id;
            await tabs.open(note("b.md"), { copy: true, newTab: true });

            await tabs.dragBeside(first, "right");

            expect(get(tabs.state).split!.right).toBe(first);
            expect(get(tabs.state).activeId).toBe(first);
            expect(sides()).toEqual(["a.md", "b.md"]);
        });

        it("puts another tab beside the one in use", async () => {
            await open("a.md", "b.md", "c.md");
            await tabs.dragBeside(id("a.md"), "left");
            expect(sides()).toEqual(["a.md", "c.md"]);
            expect(active()).toBe("a.md");
        });

        it("swaps the sides of a split, and keeps a tab on its own side", async () => {
            await paired();
            await tabs.dragBeside(id("c.md"), "right");
            expect(sides()).toEqual(["b.md", "c.md"]);
            await tabs.dragBeside(id("c.md"), "left");
            expect(sides()).toEqual(["c.md", "b.md"]);
        });

        it("puts a file on its side with an empty tab in use, when no tab is open", async () => {
            await tabs.dragFileBeside(note("a.md"), "right");

            const { split, activeId } = get(tabs.state);
            expect(all()).toHaveLength(2);
            expect(sides()).toEqual([undefined, "a.md"]);
            expect(split!.left).toBe(activeId);
        });

        it("opens a file beside the tab in use", async () => {
            await open("a.md");
            await tabs.dragFileBeside(note("b.md"), "left");
            expect(sides()).toEqual(["b.md", "a.md"]);
            expect(active()).toBe("b.md");
        });

        it("uses the open tab of a file", async () => {
            await open("a.md", "b.md", "c.md");
            await tabs.dragFileBeside(note("a.md"), "right");
            expect(all()).toHaveLength(3);
            expect(sides()).toEqual(["c.md", "a.md"]);
        });

        it("does for the file in use what a drag of its tab does", async () => {
            await open("a.md", "b.md");
            await tabs.dragFileBeside(note("b.md"), "right");
            expect(all()).toHaveLength(2);
            expect(sides()).toEqual(["a.md", "b.md"]);
            expect(active()).toBe("b.md");
        });

        it("opens a file on the side of a split, and keeps the tab that was there", async () => {
            await paired();
            await tabs.dragFileBeside(note("d.md"), "left");
            expect(sides()).toEqual(["d.md", "c.md"]);
            expect(all()).toHaveLength(4);
        });

        it("moves the file of the other side over", async () => {
            await paired();
            await tabs.dragFileBeside(note("b.md"), "right");
            expect(sides()).toEqual(["c.md", "b.md"]);
        });
    });

    it("puts the target to the right of the active tab, and uses it", async () => {
        await open("a.md");
        await tabs.beside(note("b.md"));
        expect(sides()).toEqual(["a.md", "b.md"]);
        expect(active()).toBe("b.md");
        expect(get(tabs.state).split!.share).toBe(0.5);
    });

    it("puts the target to the left when asked", async () => {
        await open("a.md");
        await tabs.beside(note("b.md"), "left");
        expect(sides()).toEqual(["b.md", "a.md"]);
        expect(active()).toBe("b.md");
    });

    it("uses the open tab of the target", async () => {
        await paired();
        expect(all()).toHaveLength(3);
        expect(sides()).toEqual(["b.md", "c.md"]);
    });

    it("gives the side that is not in use to the next target", async () => {
        await paired();
        await tabs.beside(note("a.md"));
        expect(sides()).toEqual(["a.md", "c.md"]);
        expect(active()).toBe("a.md");
    });

    it("gives the named side to the target", async () => {
        await paired();
        await tabs.beside(note("a.md"), "right");
        expect(sides()).toEqual(["b.md", "a.md"]);
        expect(active()).toBe("a.md");
    });

    it("changes the sides when the other one is asked for on this side", async () => {
        await paired();
        await tabs.beside(note("b.md"), "right");
        expect(sides()).toEqual(["c.md", "b.md"]);
        expect(active()).toBe("b.md");
    });

    it("changes nothing for the target of the active tab", async () => {
        await open("a.md", "b.md");
        const before = get(tabs.state);
        await tabs.beside(note("b.md"), "left");
        await tabs.besideTab(before.activeId!);
        expect(get(tabs.state)).toEqual(before);
    });

    it("changes the sides when the tab in use is asked for the other side", async () => {
        await paired();
        tabs.share(0.3, true);
        await tabs.besideTab(id("c.md"), "left");
        expect(sides()).toEqual(["c.md", "b.md"]);
        expect(active()).toBe("c.md");
        expect(get(tabs.state).split!.share).toBe(0.3);
    });

    it("changes nothing when the tab in use is asked for its own side, or for none", async () => {
        await paired();
        const before = get(tabs.state);
        await tabs.besideTab(id("c.md"), "right");
        await tabs.besideTab(id("c.md"));
        expect(get(tabs.state)).toEqual(before);
    });

    it("changes nothing when the only tab is asked for a side", async () => {
        await open("a.md");
        const before = get(tabs.state);
        await tabs.besideTab(id("a.md"), "left");
        await tabs.besideTab(id("a.md"), "right");
        expect(get(tabs.state)).toEqual(before);
    });

    it("puts a named tab beside the active one", async () => {
        await open("a.md", "b.md");
        await tabs.besideTab(id("a.md"), "left");
        expect(sides()).toEqual(["a.md", "b.md"]);
        expect(active()).toBe("a.md");
    });

    it.each([
        ["select", () => tabs.select(id("a.md")), "a.md"],
        ["open of an open tab", () => tabs.open(note("a.md")), "a.md"],
        ["open in a new tab", () => tabs.open(note("d.md"), { newTab: true }), "d.md"],
        ["cycle", () => tabs.cycle(-1), "a.md"],
        ["blank", () => tabs.blank(), undefined],
    ])("shows the tab of %s in the side in use", async (_name, act, expected) => {
        await paired();
        // The tabs stand as a, c, b, so one step back from c is a.
        await act();
        expect(sides()).toEqual(["b.md", expected]);
        expect(active()).toBe(expected);
    });

    it("shows a reopened tab in the side in use", async () => {
        await paired();
        await tabs.close(id("a.md"));
        await tabs.select(id("b.md"));
        await tabs.reopen();
        expect(sides()).toEqual(["a.md", "c.md"]);
        expect(active()).toBe("a.md");
    });

    it("only changes the side in use for a tab of the pair", async () => {
        await paired();
        await tabs.select(id("b.md"));
        expect(sides()).toEqual(["b.md", "c.md"]);
        expect(active()).toBe("b.md");
        await tabs.open(note("c.md"));
        await tabs.cycle(1);
        expect(sides()).toEqual(["b.md", "c.md"]);
        expect(active()).toBe("b.md");
    });

    it("never shows one file on both sides for a copy", async () => {
        await paired();
        await tabs.open(note("b.md"), { copy: true, newTab: true });
        expect(sides()).toEqual(["b.md", "c.md"]);
        expect(active()).toBe("b.md");
        expect(get(tabs.state).split!.left).toBe(get(tabs.state).activeId);
    });

    it("ends the split when a step leads to the file of the other side", async () => {
        await open("b.md");
        await tabs.beside(note("c.md"));
        await tabs.open(note("b.md"), { replace: true });
        expect(get(tabs.state).split).toBeNull();
        expect(active()).toBe("b.md");
    });

    it("ends the split when one side closes, and uses the other side", async () => {
        await paired();
        await tabs.close(id("c.md"));
        expect(get(tabs.state).split).toBeNull();
        expect(active()).toBe("b.md");
    });

    it("keeps the side in use when the other side closes", async () => {
        await paired();
        await tabs.close(id("b.md"));
        expect(get(tabs.state).split).toBeNull();
        expect(active()).toBe("c.md");
    });

    it("keeps the split when another tab closes", async () => {
        await paired();
        await tabs.close(id("a.md"));
        expect(sides()).toEqual(["b.md", "c.md"]);
    });

    it("keeps the tab and the split when a save fails", async () => {
        await paired();
        const right = id("c.md");
        flushes.register(
            () => ({ tabId: right, repoId: REPO, path: "c.md" }),
            () => Promise.reject(new Error("disk full")),
        );
        expect(await tabs.close(right)).toBe(false);
        await tabs.open(note("d.md"));
        expect(sides()).toEqual(["b.md", "c.md"]);
        expect(active()).toBe("c.md");
        expect(failures).toHaveBeenCalled();
    });

    it("ends the split when the notebook of one side goes", async () => {
        await open("a.md");
        await tabs.beside(note("b.md", "other"));
        await tabs.keepRepos([REPO]);
        expect(get(tabs.state).split).toBeNull();
        expect(active()).toBe("a.md");
    });

    it("ends the split when a side loses its screen but keeps its tab", async () => {
        await open("a.md");
        await tabs.beside(note("b.md"));
        await tabs.open(note("c.md", "other"));
        await tabs.keepRepos([REPO]);
        expect(get(tabs.state).split).toBeNull();
        expect(active()).toBe("b.md");
    });

    it("keeps the split through a rename, a move and a pin", async () => {
        await paired();
        await tabs.rename(REPO, "c.md", "d.md");
        await tabs.move(id("a.md"), id("b.md"));
        await tabs.pin(id("a.md"), true);
        expect(sides()).toEqual(["b.md", "d.md"]);
        await tabs.saved();
        const again = make();
        await again.restore();
        expect(sides(again)).toEqual(["b.md", "d.md"]);
    });

    it("ends the split and keeps both tabs", async () => {
        await paired();
        await tabs.endSplit();
        expect(get(tabs.state).split).toBeNull();
        expect(all()).toHaveLength(3);
        expect(active()).toBe("c.md");
    });

    it("keeps both sides alive, whatever was used since", async () => {
        await paired();
        for (let index = 0; index < TabManager.ALIVE; index += 1) await open(`${index}.md`);
        const { split, alive } = get(tabs.state);
        expect(split!.left).toBe(id("b.md"));
        expect(alive.slice(0, 2)).toEqual([split!.right, split!.left]);
        expect(alive).toHaveLength(TabManager.ALIVE);
    });

    it("lists the tabs on screen from left to right", async () => {
        expect(TabManager.shownIds(get(tabs.state))).toEqual([]);
        await open("a.md");
        expect(TabManager.shownIds(get(tabs.state))).toEqual([id("a.md")]);
        await tabs.beside(note("b.md"), "left");
        expect(TabManager.shownIds(get(tabs.state))).toEqual([id("b.md"), id("a.md")]);
    });

    it("holds the share between a quarter and three quarters", async () => {
        await paired();
        tabs.share(0.1, false);
        expect(get(tabs.state).split!.share).toBe(0.25);
        tabs.share(0.9, false);
        expect(get(tabs.state).split!.share).toBe(0.75);
    });

    it("writes the share only when it is done", async () => {
        await paired();
        const kept = async () => {
            await tabs.saved();
            const store = await AppStore.load();
            return (await store.get<{ split: { share: number } }>("tabs"))!.split.share;
        };
        tabs.share(0.6, false);
        expect(await kept()).toBe(0.5);
        tabs.share(0.7, true);
        expect(await kept()).toBe(0.7);
    });

    it("brings the pair and the share back after a restart", async () => {
        await paired();
        tabs.share(0.3, true);
        await tabs.saved();
        const again = make();
        await again.restore();
        expect(sides(again)).toEqual(["b.md", "c.md"]);
        expect(active(again)).toBe("c.md");
        expect(get(again.state).split!.share).toBe(0.3);
        expect(get(again.state).alive).toHaveLength(2);
    });

    it.each([
        ["no pair", undefined],
        ["a pair with a tab that is gone", { left: "one", right: "gone", share: 0.5 }],
    ])("brings no split back from tabs kept with %s", async (_name, split) => {
        const store = await AppStore.load();
        const kept = [new TabState("one", [note("a.md")])];
        await store.set("tabs", { tabs: kept, activeId: "one", split });
        await tabs.restore();
        expect(get(tabs.state).split).toBeNull();
        expect(active()).toBe("a.md");
    });
});
