import { get, writable, type Readable, type Writable } from "svelte/store";
import type { MenuEntry, MenuItem } from "./Menu";
import type { MenuState } from "./MenuState";
import type { PanelState } from "./PanelState";
import type { QuestionState } from "./QuestionState";

/** What is open: at most one menu, question or panel. It returns the focus when that closes. */
export class OverlayStore {
    // Below this host width, menus and dialogs are bottom sheets.
    static readonly NARROW = 560;

    private menuStore: Writable<MenuState | null> = writable(null);
    private questionStore: Writable<QuestionState | null> = writable(null);
    private panelStore: Writable<PanelState | null> = writable(null);
    public readonly panel: Readable<PanelState | null> = { subscribe: this.panelStore.subscribe };
    public readonly menu: Readable<MenuState | null> = { subscribe: this.menuStore.subscribe };
    public readonly question: Readable<QuestionState | null> = {
        subscribe: this.questionStore.subscribe,
    };

    #host: HTMLElement | null = null;
    #opener: HTMLElement | null = null;
    #ids = 0;

    get host(): HTMLElement {
        return this.#host ?? document.body;
    }

    get narrow(): boolean {
        const width = this.#host?.clientWidth ?? 0;
        return width > 0 && width < OverlayStore.NARROW;
    }

    attach(host: HTMLElement): void {
        this.#host = host;
    }

    detach(): void {
        this.dismiss();
        this.#host = null;
    }

    nextId(): number {
        return ++this.#ids;
    }

    // False when nothing opened, because a question or a panel is modal.
    openMenu(menu: MenuState, opener: HTMLElement | null): boolean {
        if (get(this.questionStore) || get(this.panelStore)) return false;
        const earlier = get(this.menuStore);
        if (!earlier) this.#opener = opener;
        this.menuStore.set(menu);
        earlier?.onclose?.();
        return true;
    }

    // With an id, only that menu closes.
    closeMenu(id?: number): void {
        const menu = get(this.menuStore);
        if (!menu || (id !== undefined && menu.id !== id)) return;
        this.menuStore.set(null);
        this.#restore();
        menu.onclose?.();
    }

    relist(id: number, entries: MenuEntry[]): void {
        this.menuStore.update((menu) => (menu?.id === id ? { ...menu, entries } : menu));
    }

    enter(item: MenuItem): void {
        this.menuStore.update((menu) => menu && { ...menu, trail: [...menu.trail, item] });
    }

    // Keeps the first `depth` submenus open.
    leave(depth: number): void {
        this.menuStore.update((menu) => menu && { ...menu, trail: menu.trail.slice(0, depth) });
    }

    // Closing what is open first puts the focus back where the user was, and that element
    // is where the next one returns it.
    openQuestion(question: QuestionState): void {
        this.dismiss();
        this.#opener = document.activeElement as HTMLElement | null;
        this.questionStore.set(question);
    }

    openPanel(panel: PanelState): void {
        this.dismiss();
        this.#opener = document.activeElement as HTMLElement | null;
        this.panelStore.set(panel);
    }

    closePanel(): void {
        const panel = get(this.panelStore);
        if (!panel) return;
        this.panelStore.set(null);
        this.#restore();
        panel.onclose?.();
    }

    closeQuestion(id: number): void {
        if (get(this.questionStore)?.id !== id) return;
        this.questionStore.set(null);
        this.#restore();
    }

    // For something that opens and was not asked for in this window, such as a link.
    giveWay(): void {
        this.closeMenu();
        this.closePanel();
        const question = get(this.questionStore);
        if (!question?.stays) question?.answer(false, "");
    }

    dismiss(): void {
        this.closeMenu();
        this.closePanel();
        get(this.questionStore)?.answer(false, "");
    }

    #restore(): void {
        const opener = this.#opener;
        if (opener?.isConnected) opener.focus({ preventScroll: true });
    }
}
