import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get, writable, type Readable, type Writable } from "svelte/store";
import type { FlushRegistry } from "../../components/shell/FlushRegistry";
import type { TabSplit } from "../../components/shell/TabSplit";
import { TabState } from "../../components/shell/TabState";
import type { TabsState } from "../../components/shell/TabsState";
import type { TabTarget } from "../../components/shell/TabTarget";
import { OutsideFile } from "./outside/OutsideFile";
import { AppStore } from "./services/AppStore";

/**
 * The open tabs. Every change that takes a screen away first saves it, and does not happen when
 * the save fails. Changes run one after another, in the order of the calls.
 */
export class TabManager {
    // The screens that stay mounted. A screen past this is saved and unmounted.
    static readonly ALIVE = 8;

    private static readonly KEY = "tabs";
    // Neither side gets narrower than this part of the width.
    private static readonly LEAST_SHARE = 0.25;

    private readonly store: Writable<TabsState> = writable({
        tabs: [],
        activeId: null,
        alive: [],
        split: null,
    });
    public readonly state: Readable<TabsState> = { subscribe: this.store.subscribe };

    private closed: { tab: TabState; at: number }[] = [];
    private opened = new Set<(target: TabTarget) => void>();
    private shown = new Set<() => void>();
    private queue: Promise<unknown> = Promise.resolve();
    private writes: Promise<unknown> = Promise.resolve();

    constructor(
        private readonly flushes: FlushRegistry,
        private readonly onSaveFailed: () => void,
    ) {}

    // The tabs on screen, from left to right.
    static shownIds({ split, activeId }: TabsState): string[] {
        if (split) return [split.left, split.right];
        return activeId ? [activeId] : [];
    }

    // False for the tab in use, and for a second tab of its file, while there is no split.
    static canStandBeside({ tabs, activeId, split }: TabsState, id: string): boolean {
        if (split) return true;
        const target = (of: string | null) => TabState.target(tabs.find((tab) => tab.id === of));
        const used = target(activeId);
        return id !== activeId && !(used && TabState.same(used, target(id)));
    }

    activeTab(): TabState | null {
        const { tabs, activeId } = get(this.store);
        return tabs.find((tab) => tab.id === activeId) ?? null;
    }

    restore(): Promise<void> {
        return this.run(async () => {
            const kept = await (await AppStore.load()).get<TabsState>(TabManager.KEY);
            if (!kept?.tabs) return;
            const tabs = kept.tabs.map(
                (tab) => new TabState(tab.id, tab.history, tab.index, tab.pinned),
            );
            const active = kept.activeId;
            const split = this.restored(tabs, active, kept.split);
            const alive = this.onScreen(active, split);
            this.store.set({ tabs, activeId: active, alive, split });
        });
    }

    // Hears of every target that is asked for, also when it shows already.
    onOpen(listener: (target: TabTarget) => void): () => void {
        this.opened.add(listener);
        return () => this.opened.delete(listener);
    }

    // Hears of every ask to show a tab: a target, a chosen tab, or a step in one. A restore of
    // the kept tabs is no such ask.
    onShow(listener: () => void): () => void {
        this.shown.add(listener);
        return () => this.shown.delete(listener);
    }

    // A tab that shows the target is selected, except for a `copy`. Without `newTab` the active
    // tab moves to it. With `replace` the active tab has it instead of its place of now, so that
    // back passes over that place.
    open(
        target: TabTarget,
        options: { newTab?: boolean; copy?: boolean; replace?: boolean } = {},
    ): Promise<void> {
        // Told at once, so that the order of the calls is the order that is heard.
        this.opened.forEach((listener) => listener(target));
        this.told();
        return this.run(async () => {
            const { tabs } = get(this.store);
            const shown =
                options.copy || options.replace
                    ? undefined
                    : tabs.find((tab) => TabState.same(TabState.target(tab), target));
            if (shown) return this.apply(tabs, shown.id);
            const active = this.activeTab();
            if (!active || (options.newTab && TabState.target(active))) {
                const tab = new TabState(this.newId(), [target]);
                return this.apply([...tabs, tab], tab.id);
            }
            const kept = active.index + (options.replace ? 0 : 1);
            const history = [...active.history.slice(0, kept), target];
            await this.replace(new TabState(active.id, history, history.length - 1, active.pinned));
        });
    }

    // Puts the target on screen next to the active tab, and uses it. It takes the named side, or
    // else the one that is not in use.
    beside(target: TabTarget, side?: "left" | "right"): Promise<void> {
        this.opened.forEach((listener) => listener(target));
        this.told();
        return this.run(async () => {
            const { tabs } = get(this.store);
            const open = tabs.find((tab) => TabState.same(TabState.target(tab), target));
            const tab = open ?? new TabState(this.newId(), [target]);
            await this.pair(open ? tabs : [...tabs, tab], tab.id, side);
        });
    }

    besideTab(tabId: string, side?: "left" | "right"): Promise<void> {
        this.told();
        return this.run(async () => {
            const { tabs } = get(this.store);
            if (tabs.some((tab) => tab.id === tabId)) await this.pair(tabs, tabId, side);
        });
    }

    // A drag puts any tab on a side, also the one in use, which the menu does not.
    dragBeside(tabId: string, side: "left" | "right"): Promise<void> {
        this.told();
        return this.run(async () => {
            const { tabs } = get(this.store);
            if (tabs.some((tab) => tab.id === tabId)) await this.dropped(tabs, tabId, side);
        });
    }

    // As `dragBeside`, for a dragged file. The tab in use comes before another one of the file.
    dragFileBeside(target: TabTarget, side: "left" | "right"): Promise<void> {
        this.opened.forEach((listener) => listener(target));
        this.told();
        return this.run(async () => {
            const { tabs } = get(this.store);
            const shows = (tab: TabState) => TabState.same(TabState.target(tab), target);
            const active = this.activeTab();
            const open = active && shows(active) ? active : tabs.find(shows);
            const tab = open ?? new TabState(this.newId(), [target]);
            await this.dropped(open ? tabs : [...tabs, tab], tab.id, side);
        });
    }

    // Both tabs stay open, and the one in use stays on screen.
    endSplit(): Promise<void> {
        return this.run(async () => {
            const { tabs, activeId } = get(this.store);
            await this.apply(tabs, activeId, null);
        });
    }

    // Moves the line between the sides. `done` says that it came to rest, so it is kept.
    share(share: number, done: boolean): void {
        const { split } = get(this.store);
        if (!split) return;
        const next = { ...split, share: this.held(share) };
        this.store.update((state) => ({ ...state, split: next }));
        if (done) this.persist();
    }

    // Puts a target where the tab is now, and keeps the places before and after it. The chosen
    // tab stays chosen. False when the tab is gone or its screen did not save.
    exchange(tabId: string, target: TabTarget): Promise<boolean> {
        return this.run(async () => {
            const tab = get(this.store).tabs.find((entry) => entry.id === tabId);
            if (!tab || !(await this.saveScreen(tabId))) return false;
            const { history, index, pinned } = tab;
            const places = history.map((at, place) => (place === index ? target : at));
            const next = new TabState(tabId, places, index, pinned);
            const { tabs, activeId } = get(this.store);
            if (activeId === tabId) {
                this.opened.forEach((listener) => listener(target));
                this.told();
            }
            await this.apply(
                tabs.map((entry) => (entry.id === tabId ? next : entry)),
                activeId,
            );
            return true;
        });
    }

    // Selects a tab that shows this screen of the repo, whatever it is narrowed to. A screen with
    // no tab opens in a new one. With `anyRepo` a tab of another repo shows the screen too.
    async reveal(target: TabTarget, { anyRepo = false } = {}): Promise<void> {
        await this.queue;
        const { tabs, activeId } = get(this.store);
        const shown = tabs.filter((tab) => {
            const at = TabState.target(tab);
            // A tab of one note's graph is not one of all notebooks.
            const same = anyRepo ? at?.path === target.path : at?.repoId === target.repoId;
            return at?.kind === target.kind && same;
        });
        const tab = shown.find((entry) => entry.id === activeId) ?? shown[0];
        if (!tab) return this.open(target, { newTab: true });
        const asked = TabState.target(tab) ?? target;
        this.opened.forEach((listener) => listener(asked));
        return this.select(tab.id);
    }

    // An empty tab, which the next target fills.
    blank(): Promise<void> {
        this.told();
        return this.run(async () => {
            const { tabs } = get(this.store);
            const empty = tabs.find((tab) => !TabState.target(tab));
            const tab = empty ?? new TabState(this.newId());
            await this.apply(empty ? tabs : [...tabs, tab], tab.id);
        });
    }

    select(id: string): Promise<void> {
        this.told();
        return this.run(async () => {
            const { tabs } = get(this.store);
            if (tabs.some((tab) => tab.id === id)) await this.apply(tabs, id);
        });
    }

    // Puts a tab at the place that another one has, and keeps the chosen tab chosen.
    move(id: string, to: string): Promise<void> {
        return this.run(async () => {
            const { tabs, activeId } = get(this.store);
            const at = tabs.findIndex((tab) => tab.id === to);
            const moved = tabs.find((tab) => tab.id === id);
            if (!moved || at < 0 || id === to) return;
            const rest = tabs.filter((tab) => tab !== moved);
            rest.splice(at, 0, moved);
            await this.apply(rest, activeId);
        });
    }

    // Selects the tab that is `step` places from the active one, around the ends.
    cycle(step: number): Promise<void> {
        this.told();
        return this.run(async () => {
            const { tabs, activeId } = get(this.store);
            if (tabs.length === 0) return;
            const at = tabs.findIndex((tab) => tab.id === activeId);
            await this.apply(tabs, tabs[(at + step + tabs.length) % tabs.length].id);
        });
    }

    pin(id: string, pinned: boolean): Promise<void> {
        return this.run(async () => {
            const { tabs, activeId } = get(this.store);
            const next = tabs.map((tab) =>
                tab.id === id ? new TabState(id, tab.history, tab.index, pinned) : tab,
            );
            await this.apply(next, activeId);
        });
    }

    close(id: string): Promise<boolean> {
        return this.run(async () => {
            const { tabs, activeId, split } = get(this.store);
            const at = tabs.findIndex((tab) => tab.id === id);
            if (at < 0 || tabs[at].pinned || !(await this.saveScreen(id))) return false;
            if (TabState.target(tabs[at])) this.closed.push({ tab: tabs[at], at });
            const rest = tabs.filter((tab) => tab.id !== id);
            const neighbor = rest[Math.min(at, rest.length - 1)]?.id ?? null;
            // The other side of a pair is on screen already, so it comes before the neighbor.
            const other = split && (split.left === id ? split.right : split.left);
            await this.apply(rest, activeId === id ? (other ?? neighbor) : activeId);
            return true;
        });
    }

    reopen(): Promise<void> {
        this.told();
        return this.run(async () => {
            const last = this.closed.pop();
            if (!last) return;
            const tabs = [...get(this.store).tabs];
            tabs.splice(Math.min(last.at, tabs.length), 0, last.tab);
            await this.apply(tabs, last.tab.id);
        });
    }

    back(): Promise<void> {
        return this.step(-1);
    }

    forward(): Promise<void> {
        return this.step(1);
    }

    // Points every place at or inside `from` to its new path. The caller saves the screens
    // before it renames the files.
    rename(repoId: string, from: string, to: string): Promise<void> {
        const inside = (path?: string) => path === from || !!path?.startsWith(`${from}/`);
        const renamed = (path: string) => to + path.slice(from.length);
        const moved = (target: TabTarget) => {
            // A change of a sync is found by the name that the file had then.
            if (target.repoId !== repoId || target.kind === "change") return target;
            const next = { ...target };
            if (inside(next.path)) next.path = renamed(next.path!);
            if (inside(next.set)) next.set = renamed(next.set!);
            return next;
        };
        const change = (tab: TabState) =>
            new TabState(tab.id, tab.history.map(moved), tab.index, tab.pinned);
        // In turn with the other changes, because one that runs now would put old paths back.
        return this.run(async () => {
            this.closed = this.closed.map(({ tab, at }) => ({ tab: change(tab), at }));
            this.store.update((state) => ({ ...state, tabs: state.tabs.map(change) }));
            this.persist();
        });
    }

    // Drops every place of a repo that is no longer in the list.
    keepRepos(repoIds: string[]): Promise<void> {
        return this.run(async () => {
            // A file in no notebook is in no list, and stays.
            const kept = (target: TabTarget) =>
                target.repoId === "" ||
                OutsideFile.is(target.repoId) ||
                repoIds.includes(target.repoId);
            const trimmed = (tab: TabState): TabState[] => {
                if (tab.history.every(kept)) return [tab];
                const history = tab.history.filter(kept);
                return history.length
                    ? [new TabState(tab.id, history, history.length - 1, tab.pinned)]
                    : [];
            };
            const { tabs, activeId, split } = get(this.store);
            this.closed = this.closed.flatMap(({ tab, at }) =>
                trimmed(tab).map((left) => ({ tab: left, at })),
            );
            const rest = tabs.flatMap(trimmed);
            const sides = split ? [split.left, split.right] : [];
            // A side that loses the screen it shows ends the pair, also when its tab stays.
            const lost = tabs.some((tab) => {
                const at = TabState.target(tab);
                return sides.includes(tab.id) && !!at && !kept(at);
            });
            const stays = (id: string | null | undefined) => rest.some((tab) => tab.id === id);
            const other = sides.find((id) => id !== activeId && stays(id));
            const active = stays(activeId) ? activeId : (other ?? rest[0]?.id ?? null);
            await this.apply(rest, active, lost ? null : undefined);
        });
    }

    // Settles when the last change is in the store.
    async saved(): Promise<void> {
        await this.queue;
        await this.writes;
    }

    private step(by: number): Promise<void> {
        this.told();
        return this.run(async () => {
            const active = this.activeTab();
            if (!active || !active.history[active.index + by]) return;
            const { id, history, index, pinned } = active;
            await this.replace(new TabState(id, history, index + by, pinned));
        });
    }

    // Puts a tab in place of the one with its id, whose screen goes away.
    private async replace(next: TabState): Promise<void> {
        if (!(await this.saveScreen(next.id))) return;
        const { tabs } = get(this.store);
        await this.apply(
            tabs.map((tab) => (tab.id === next.id ? next : tab)),
            next.id,
        );
    }

    // Puts the tab in a side of the pair, or makes a pair of it and the active tab.
    private async pair(tabs: TabState[], id: string, side?: "left" | "right"): Promise<void> {
        const { activeId, split } = get(this.store);
        if (!activeId) return this.apply(tabs, id);
        // A tab of a file that is on screen already stands for that side.
        const wanted =
            [split?.left, split?.right, activeId].find(
                (shown) => shown && this.sameScreen(tabs, shown, id),
            ) ?? id;
        // The tab in use moves only between the sides of a split.
        if (wanted === activeId && !(split && side && split[side] !== wanted)) return;
        const free = split && activeId === split.right ? "left" : "right";
        const at = side ?? free;
        const over = at === "left" ? "right" : "left";
        const next: TabSplit = split
            ? { ...split, [at]: wanted }
            : { left: activeId, right: activeId, share: 0.5, [at]: wanted };
        // A tab that changes its side leaves its old one to the tab that it takes the place of.
        if (split?.[over] === wanted) next[over] = split[at];
        await this.apply(tabs, wanted, next);
    }

    // Without a split, what is in use has no tab to stand beside, so its neighbor in the row
    // takes the other side, or else a new empty tab, which is then in use. The same with no tab
    // open.
    private async dropped(tabs: TabState[], id: string, side: "left" | "right"): Promise<void> {
        const { activeId, split } = get(this.store);
        const used = !activeId || id === activeId || this.sameScreen(tabs, id, activeId);
        if (split || !used) return this.pair(tabs, id, side);
        const at = tabs.findIndex((tab) => tab.id === id);
        const near = [...tabs.slice(0, at).reverse(), ...tabs.slice(at + 1)];
        const beside = near.find((tab) => !this.sameScreen(tabs, tab.id, id));
        const other = beside ?? new TabState(this.newId());
        const next: TabSplit =
            side === "left"
                ? { left: id, right: other.id, share: 0.5 }
                : { left: other.id, right: id, share: 0.5 };
        await this.apply(beside ? tabs : [...tabs, other], beside ? id : other.id, next);
    }

    // The pair after `activeId` comes into use. A tab outside the pair takes the side in use.
    private fit(tabs: TabState[], activeId: string | null): TabSplit | null {
        const { split, activeId: used } = get(this.store);
        const exists = (id: string) => tabs.some((tab) => tab.id === id);
        if (!split || !activeId || !exists(split.left) || !exists(split.right)) return null;
        if (activeId === split.left || activeId === split.right) return split;
        let side: "left" | "right" = used === split.right ? "right" : "left";
        const over = side === "left" ? "right" : "left";
        // A second tab of the file in the other side goes there, not beside it.
        if (this.sameScreen(tabs, split[over], activeId)) side = over;
        return { ...split, [side]: activeId };
    }

    private restored(
        tabs: TabState[],
        activeId: string | null,
        split: TabSplit | null | undefined,
    ): TabSplit | null {
        if (!split || split.left === split.right) return null;
        const { left, right } = split;
        const there = [left, right].every((id) => tabs.some((tab) => tab.id === id));
        if (!there || (activeId !== left && activeId !== right)) return null;
        return { left, right, share: this.held(split.share) };
    }

    private held(share: number): number {
        return Math.min(1 - TabManager.LEAST_SHARE, Math.max(TabManager.LEAST_SHARE, share));
    }

    private sameScreen(tabs: TabState[], a: string, b: string): boolean {
        const target = (id: string) => TabState.target(tabs.find((tab) => tab.id === id));
        const first = target(a);
        return !!first && TabState.same(first, target(b));
    }

    // `wanted` is the pair to have. Without it the pair of now is made to fit the active tab.
    private async apply(
        tabs: TabState[],
        activeId: string | null,
        wanted?: TabSplit | null,
    ): Promise<void> {
        const exists = (id: string) => tabs.some((tab) => tab.id === id);
        let split = wanted === undefined ? this.fit(tabs, activeId) : wanted;
        // One file never stands on both sides: that would be two editors of it.
        if (split && this.sameScreen(tabs, split.left, split.right)) split = null;
        const used = this.onScreen(activeId, split);
        const alive = [
            ...used,
            ...get(this.store).alive.filter((id) => !used.includes(id) && exists(id)),
        ];
        const first = Math.max(used.length, 1);
        for (let at = alive.length - 1; at >= first && alive.length > TabManager.ALIVE; at -= 1) {
            if (await this.saveScreen(alive[at])) alive.splice(at, 1);
        }
        // Pinned tabs stand first, each group in its own order.
        const ordered = [...tabs.filter((tab) => tab.pinned), ...tabs.filter((tab) => !tab.pinned)];
        // The line can move while a screen saves.
        const share = get(this.store).split?.share;
        if (split && share !== undefined) split = { ...split, share };
        this.store.set({ tabs: ordered, activeId, alive, split });
        this.persist();
    }

    // The tabs on screen, the one in use first, as the order of use has them.
    private onScreen(activeId: string | null, split: TabSplit | null): string[] {
        if (!activeId) return [];
        if (!split) return [activeId];
        return [activeId, activeId === split.left ? split.right : split.left];
    }

    private async saveScreen(tabId: string): Promise<boolean> {
        try {
            await this.flushes.flushTab(tabId);
            return true;
        } catch {
            this.onSaveFailed();
            return false;
        }
    }

    private persist(): void {
        const { tabs, activeId, split } = get(this.store);
        this.writes = this.writes.then(async () => {
            try {
                const store = await AppStore.load();
                await store.set(TabManager.KEY, { tabs, activeId, split });
                await store.save();
            } catch (error) {
                await warn("the open tabs were not saved", { error: String(error) });
            }
        });
    }

    private told(): void {
        this.shown.forEach((listener) => listener());
    }

    private run<T>(change: () => Promise<T>): Promise<T> {
        const next = this.queue.then(change);
        this.queue = next.catch(() => {});
        return next;
    }

    private newId(): string {
        return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    }
}
