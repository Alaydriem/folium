import { writable, type Readable, type Writable } from "svelte/store";
import { AppStore } from "../services/AppStore";
import type { NotePanelTab } from "./NotePanelTab";

/** Whether the panel beside a note is open, and on which tab. All notes follow it. */
export class NotePanelChoice {
    static readonly shared = new NotePanelChoice();

    private static readonly OPEN = "note_panel_open";
    private static readonly TAB = "note_panel_tab";

    readonly open: Readable<boolean>;
    readonly tab: Readable<NotePanelTab>;

    #open: Writable<boolean> = writable(true);
    #tab: Writable<NotePanelTab> = writable("info");
    #loaded: Promise<void> | null = null;
    // What was chosen here wins over a slow answer of the store.
    #chosen = new Set<string>();

    constructor() {
        this.open = { subscribe: this.#open.subscribe };
        this.tab = { subscribe: this.#tab.subscribe };
    }

    load(): Promise<void> {
        this.#loaded ??= this.#read();
        return this.#loaded;
    }

    setOpen(open: boolean): Promise<void> {
        this.#open.set(open);
        return this.#keep(NotePanelChoice.OPEN, open);
    }

    setTab(tab: NotePanelTab): Promise<void> {
        this.#tab.set(tab);
        return this.#keep(NotePanelChoice.TAB, tab);
    }

    async #read(): Promise<void> {
        const store = await AppStore.load();
        const open = await store.get<boolean>(NotePanelChoice.OPEN);
        const tab = await store.get<NotePanelTab>(NotePanelChoice.TAB);
        if (!this.#chosen.has(NotePanelChoice.OPEN)) this.#open.set(open ?? true);
        if (!this.#chosen.has(NotePanelChoice.TAB)) {
            this.#tab.set(tab === "relations" ? tab : "info");
        }
    }

    async #keep(key: string, value: unknown): Promise<void> {
        this.#chosen.add(key);
        const store = await AppStore.load();
        await store.set(key, value);
        await store.save();
    }
}
