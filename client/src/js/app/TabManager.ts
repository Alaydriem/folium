import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get, writable, type Readable, type Writable } from "svelte/store";
import type { FlushRegistry } from "../../components/shell/FlushRegistry";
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

    private readonly store: Writable<TabsState> = writable({
        tabs: [],
        activeId: null,
        alive: [],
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
            this.store.set({ tabs, activeId: active, alive: active ? [active] : [] });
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
            const { tabs, activeId } = get(this.store);
            const at = tabs.findIndex((tab) => tab.id === id);
            if (at < 0 || tabs[at].pinned || !(await this.saveScreen(id))) return false;
            if (TabState.target(tabs[at])) this.closed.push({ tab: tabs[at], at });
            const rest = tabs.filter((tab) => tab.id !== id);
            const neighbor = rest[Math.min(at, rest.length - 1)]?.id ?? null;
            await this.apply(rest, activeId === id ? neighbor : activeId);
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
            if (target.repoId !== repoId) return target;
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
            const { tabs, activeId } = get(this.store);
            this.closed = this.closed.flatMap(({ tab, at }) =>
                trimmed(tab).map((left) => ({ tab: left, at })),
            );
            const rest = tabs.flatMap(trimmed);
            const active = rest.some((tab) => tab.id === activeId)
                ? activeId
                : (rest[0]?.id ?? null);
            await this.apply(rest, active);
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

    private async apply(tabs: TabState[], activeId: string | null): Promise<void> {
        const exists = (id: string) => tabs.some((tab) => tab.id === id);
        const used = activeId ? [activeId] : [];
        const alive = [
            ...used,
            ...get(this.store).alive.filter((id) => id !== activeId && exists(id)),
        ];
        for (let at = alive.length - 1; at > 0 && alive.length > TabManager.ALIVE; at -= 1) {
            if (await this.saveScreen(alive[at])) alive.splice(at, 1);
        }
        // Pinned tabs stand first, each group in its own order.
        const ordered = [...tabs.filter((tab) => tab.pinned), ...tabs.filter((tab) => !tab.pinned)];
        this.store.set({ tabs: ordered, activeId, alive });
        this.persist();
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
        const { tabs, activeId } = get(this.store);
        this.writes = this.writes.then(async () => {
            try {
                const store = await AppStore.load();
                await store.set(TabManager.KEY, { tabs, activeId });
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
