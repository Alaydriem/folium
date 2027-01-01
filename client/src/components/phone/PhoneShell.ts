import { get, writable, type Readable, type Writable } from "svelte/store";
import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
import type { PickerChip } from "../../js/app/search/PickerManager";
import type { ShellServices } from "../shell/ShellServices";
import type { TabKind } from "../shell/TabKind";
import { TabState } from "../shell/TabState";
import type { TabTarget } from "../shell/TabTarget";
import type { PhoneChange } from "./PhoneChange";
import type { PhonePlace } from "./PhonePlace";
import type { PhoneReading } from "./PhoneReading";
import { PhoneStack } from "./PhoneStack";
import type { PhoneState } from "./PhoneState";

/** Where a phone is, and the way back. The screens themselves stay those of the tabs. */
export class PhoneShell {
    // The screens whose tab goes away once no way leads back to them.
    private static readonly PASSING: TabKind[] = [
        "note",
        "code",
        "artifact",
        "image",
        "graph",
        "library",
        "set",
        "versions",
        "change",
    ];

    private readonly stack = new PhoneStack();
    private readonly store: Writable<PhoneState> = writable({
        place: { view: "files" },
        under: { view: "files" },
        canBack: false,
        covered: false,
    });
    public readonly state: Readable<PhoneState> = { subscribe: this.store.subscribe };

    // The note whose relations show in a sheet, by its key.
    private readonly relationsStore: Writable<string | null> = writable(null);
    public readonly relations: Readable<string | null> = {
        subscribe: this.relationsStore.subscribe,
    };

    private readonly changeStore: Writable<PhoneChange | null> = writable(null);
    public readonly change: Readable<PhoneChange | null> = {
        subscribe: this.changeStore.subscribe,
    };

    private readonly readingStore: Writable<PhoneReading | null> = writable(null);
    public readonly reading: Readable<PhoneReading | null> = {
        subscribe: this.readingStore.subscribe,
    };

    // The note whose headings show in a sheet, by its key.
    private readonly headingsStore: Writable<string | null> = writable(null);
    public readonly headings: Readable<string | null> = { subscribe: this.headingsStore.subscribe };

    // The note whose picker is asked for, by its key, with the chip it starts on.
    private readonly pickerStore: Writable<{ key: string; start: PickerChip } | null> =
        writable(null);
    public readonly picker: Readable<{ key: string; start: PickerChip } | null> = {
        subscribe: this.pickerStore.subscribe,
    };

    // True while the window is as narrow as a phone. The shell is there in a wide window too.
    private readonly narrowStore: Writable<boolean> = writable(false);
    public readonly small: Readable<boolean> = { subscribe: this.narrowStore.subscribe };

    get narrow(): boolean {
        return get(this.narrowStore);
    }

    set narrow(narrow: boolean) {
        this.narrowStore.set(narrow);
    }

    // True while cards are picked, when a bar for them takes the place of the bottom bar.
    private readonly pickingStore: Writable<boolean> = writable(false);
    public readonly picking: Readable<boolean> = { subscribe: this.pickingStore.subscribe };

    private stops: (() => void)[] = [];
    private seen = "";
    // The ways back and the closing of tabs that are under way. What the tabs show in that
    // time is no new place.
    private returning = 0;
    // The changes of a way that are under way, in which the stack and the tabs do not agree.
    private moving = 0;

    constructor(private readonly services: ShellServices) {}

    start(): void {
        const { tabs } = this.services;
        this.stops.push(
            tabs.state.subscribe(() => {
                const target = TabState.target(tabs.activeTab());
                const key = target ? PhoneStack.key({ view: "screen", target }) : "";
                if (key === this.seen) return;
                this.seen = key;
                if (target && !this.returning) this.visit({ view: "screen", target });
            }),
            // A file that is chosen again is shown again, though no tab changes.
            tabs.onOpen((target) => this.visit({ view: "screen", target })),
        );
    }

    stop(): void {
        this.stops.splice(0).forEach((stop) => stop());
    }

    private tidied: Promise<void> = Promise.resolve();
    // What lies over a screen, the last one on top.
    private covers: (() => void)[] = [];

    // What lies over an open panel too, such as a sheet of a search.
    private fronts: (() => void)[] = [];

    // Asked before back leaves the idea page. False keeps the page.
    private leave: (() => Promise<boolean>) | null = null;
    private asking = false;

    // For the idea page, which may hold text that is not saved. The result takes it away again.
    guard(leave: () => Promise<boolean>): () => void {
        this.leave = leave;
        return () => {
            if (this.leave === leave) this.leave = null;
        };
    }

    // Settles when the tabs that left the way back are closed.
    settled(): Promise<void> {
        return this.tidied;
    }

    // For what lies over a screen, such as a full screen. The result takes it away again.
    over(close: () => void): () => void {
        this.covers.push(close);
        this.publish();
        return () => {
            if (!this.covers.includes(close)) return;
            this.covers = this.covers.filter((cover) => cover !== close);
            this.publish();
        };
    }

    // As `over`, for what lies over a panel: back closes it before the panel.
    front(close: () => void): () => void {
        this.fronts.push(close);
        this.publish();
        return () => {
            this.fronts = this.fronts.filter((front) => front !== close);
            this.publish();
        };
    }

    // As `over`, for a picking of cards.
    selecting(end: () => void): () => void {
        const gone = this.over(end);
        this.pickingStore.set(true);
        return () => {
            this.pickingStore.set(false);
            gone();
        };
    }

    files(): void {
        this.visit({ view: "files" });
    }

    showFile(repoId: string, path: string): void {
        this.visit({ view: "files", at: { repoId, path } });
    }

    inbox(): void {
        this.visit({ view: "inbox" });
    }

    showRelations(repoId: string, path: string): void {
        this.relationsStore.set(NoteGraphRequests.key(repoId, path));
    }

    closeRelations(): void {
        this.relationsStore.set(null);
    }

    showPicker(repoId: string, path: string, start: PickerChip): void {
        this.pickerStore.set({ key: NoteGraphRequests.key(repoId, path), start });
    }

    // The note that was asked has it now.
    takePicker(): void {
        this.pickerStore.set(null);
    }

    // For the note in use, whose bars lie outside its screen. The result takes it away again.
    offerChange(offered: PhoneChange): () => void {
        this.changeStore.set(offered);
        return () => this.changeStore.update((now) => (now === offered ? null : now));
    }

    read(reading: PhoneReading): void {
        this.readingStore.set(reading);
    }

    // For a note that is no longer shown.
    forget(key: string): void {
        this.readingStore.update((now) => (now?.key === key ? null : now));
        this.headingsStore.update((now) => (now === key ? null : now));
    }

    showHeadings(repoId: string, path: string): void {
        this.headingsStore.set(NoteGraphRequests.key(repoId, path));
    }

    closeHeadings(): void {
        this.headingsStore.set(null);
    }

    idea(): void {
        this.visit({ view: "idea" });
    }

    // Shows the graph or the artifacts, of the notebook used last or else one that is shown.
    async show(kind: "graph" | "library"): Promise<void> {
        const last = get(this.services.repos.current);
        const shown = get(this.services.shown.shown).filter((repo) => !repo.missing);
        const repoId = shown.find((repo) => repo.id === last)?.id ?? shown[0]?.id ?? last;
        if (!repoId) return;
        const target: TabTarget = { kind, repoId };
        await this.services.tabs.reveal(target);
        this.visit({ view: "screen", target });
    }

    // Goes on to another file in the place of this one, so that back passes over this one.
    async swap(target: TabTarget): Promise<void> {
        this.stack.replace({ view: "screen", target });
        await this.move(() => this.services.tabs.open(target, { replace: true }));
        this.publish();
    }

    // What lies over the page closes first, then the place goes back. False when there is
    // nothing left to go back from.
    async back(): Promise<boolean> {
        const { overlays, tabs } = this.services;
        const { menu, question, panel } = overlays.store;
        const front = this.fronts.pop();
        if (front) {
            front();
            this.publish();
            return true;
        }
        if (get(menu) || get(question) || get(panel)) {
            overlays.store.dismiss();
            return true;
        }
        // The repos of a backup lie over everything. With no repo there is nothing behind them.
        const { repos, waiting } = this.services.repos;
        if (get(waiting.screen)) {
            if (!get(repos).length) return false;
            waiting.leave();
            return true;
        }
        const cover = this.covers.pop();
        if (cover) {
            cover();
            this.publish();
            return true;
        }
        const top = this.stack.top;
        // The settings of a notebook lie over those of the device.
        if (this.narrow && top.view === "screen" && top.target.kind === "repos") {
            const { settingsPage } = this.services;
            if (get(repos).some((repo) => repo.id === get(settingsPage).repoId)) {
                settingsPage.set({ repoId: null });
                return true;
            }
        }
        if (top.view === "idea" && this.leave) {
            if (this.asking) return true;
            this.asking = true;
            try {
                if (!(await this.leave())) return true;
            } finally {
                this.asking = false;
            }
        }
        if (top.view === "screen" && top.target.kind === "note") {
            const { repoId, path = "" } = top.target;
            const graphs = get(NoteGraphRequests.shared.open);
            if (graphs.has(NoteGraphRequests.key(repoId, path))) {
                NoteGraphRequests.shared.close(repoId, path);
                return true;
            }
        }
        const place = this.stack.back();
        if (!place) return false;
        this.publish();
        if (place.view !== "screen") return true;
        // Asked for after it is on top, so the call adds no place.
        await this.move(() => tabs.open(place.target));
        return true;
    }

    // Shows in the tabs what the stack has on top already. No tidy judges the tabs in that
    // time, because it would close the tab that is about to show that place.
    private async move(change: () => Promise<void>): Promise<void> {
        this.moving += 1;
        this.returning += 1;
        try {
            await change();
        } finally {
            this.returning -= 1;
            this.moving -= 1;
            this.queueTidy();
        }
    }

    private visit(place: PhonePlace): void {
        this.stack.visit(place);
        this.publish();
    }

    private publish(): void {
        this.store.set({
            place: this.stack.top,
            under: this.stack.under,
            canBack: this.stack.canBack,
            covered: this.covers.length + this.fronts.length > 0,
        });
        this.queueTidy();
    }

    private queueTidy(): void {
        this.tidied = this.tidied.then(() => this.tidy());
    }

    // A phone shows no tabs, so one that nothing leads back to would only pile up. Closing a
    // tab saves its screen first, and a screen that does not save keeps its tab.
    private async tidy(): Promise<void> {
        const { tabs } = this.services;
        await tabs.saved();
        // A window of a PC that is narrow for a moment keeps its tabs.
        if (!this.narrow || !this.services.platform.mobile) return;
        for (const { id } of get(tabs.state).tabs) {
            // The end of a way that started asks for a tidy again.
            if (this.moving) return;
            // Read again each time: the way may have changed while a screen was saved.
            const target = TabState.target(get(tabs.state).tabs.find((tab) => tab.id === id));
            if (!target || !PhoneShell.PASSING.includes(target.kind)) continue;
            if (this.stack.has({ view: "screen", target })) continue;
            this.returning += 1;
            try {
                await tabs.close(id);
            } finally {
                this.returning -= 1;
            }
        }
    }
}
