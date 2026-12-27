import { get, writable, type Readable, type Writable } from "svelte/store";
import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
import type { ShellServices } from "../shell/ShellServices";
import type { TabKind } from "../shell/TabKind";
import { TabState } from "../shell/TabState";
import type { TabTarget } from "../shell/TabTarget";
import type { PhonePlace } from "./PhonePlace";
import { PhoneStack } from "./PhoneStack";
import type { PhoneState } from "./PhoneState";

/** Where a phone is, and the way back. The screens themselves stay those of the tabs. */
export class PhoneShell {
    // The screens whose tab goes away once no way leads back to them.
    private static readonly PASSING: TabKind[] = ["note", "artifact", "image", "graph", "library"];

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

    // True while the window is as narrow as a phone. The shell is there in a wide window too.
    private readonly narrowStore: Writable<boolean> = writable(false);
    public readonly small: Readable<boolean> = { subscribe: this.narrowStore.subscribe };

    get narrow(): boolean {
        return get(this.narrowStore);
    }

    set narrow(narrow: boolean) {
        this.narrowStore.set(narrow);
    }

    private stops: (() => void)[] = [];
    private seen = "";
    // The ways back and the closing of tabs that are under way. What the tabs show in that
    // time is no new place.
    private returning = 0;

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

    files(): void {
        this.visit({ view: "files" });
    }

    folder(repoId: string, path: string): void {
        this.visit({ view: "folder", repoId, path });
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

    idea(): void {
        this.visit({ view: "idea" });
    }

    // Shows the graph or the artifacts of the repo that is chosen.
    async show(kind: "graph" | "library"): Promise<void> {
        const repoId = get(this.services.repos.current);
        if (!repoId) return;
        const target: TabTarget = { kind, repoId };
        await this.services.tabs.reveal(target);
        this.visit({ view: "screen", target });
    }

    // What lies over the page closes first, then the place goes back. False when there is
    // nothing left to go back from.
    async back(): Promise<boolean> {
        const { overlays, tabs } = this.services;
        const { menu, question, panel } = overlays.store;
        if (get(menu) || get(question) || get(panel)) {
            overlays.store.dismiss();
            return true;
        }
        const cover = this.covers.pop();
        if (cover) {
            cover();
            this.publish();
            return true;
        }
        const top = this.stack.top;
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
        this.returning += 1;
        try {
            // Asked for after it is on top, so the call adds no place.
            await tabs.open(place.target);
        } finally {
            this.returning -= 1;
        }
        return true;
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
            covered: this.covers.length > 0,
        });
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
