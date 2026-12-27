import { Menu, type MenuEntry } from "./Menu";
import type { MenuAbout } from "./MenuState";
import type { OverlayStore } from "./OverlayStore";

/** Opens a menu for a right-click, a held finger, the Menu key or Shift+F10. */
export class ContextMenu {
    #store: OverlayStore;

    constructor(store: OverlayStore) {
        this.#store = store;
    }

    static isMenuKey(event: KeyboardEvent): boolean {
        return event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
    }

    // The browser menu is left alone unless this one opens. The result names the menu, or
    // is null when none opened.
    open(
        event: MouseEvent | PointerEvent | KeyboardEvent,
        title: string,
        entries: MenuEntry[],
        about: MenuAbout = {},
    ): number | null {
        if (event instanceof KeyboardEvent && !ContextMenu.isMenuKey(event)) return null;
        if (entries.length === 0) return null;
        event.preventDefault();
        event.stopPropagation();
        const target = (event.currentTarget ?? event.target) as EventTarget | null;
        const element = target instanceof HTMLElement ? target : null;
        const host = this.#store.host.getBoundingClientRect();
        const point = this.#point(event, element);
        const id = this.#store.nextId();
        const opened = this.#store.openMenu(
            {
                ...about,
                id,
                title,
                entries: Menu.arrange(entries),
                point: { x: point.x - host.left, y: point.y - host.top },
                sheet: this.#store.narrow,
                trail: [],
            },
            this.#opener(element),
        );
        return opened ? id : null;
    }

    close(id?: number): void {
        this.#store.closeMenu(id);
    }

    // A key has no position, so the menu opens under the focused row.
    #point(event: Event, element: HTMLElement | null): { x: number; y: number } {
        if (event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0)) {
            return { x: event.clientX, y: event.clientY };
        }
        const row = (element ?? document.activeElement)?.getBoundingClientRect();
        return { x: row?.left ?? 0, y: row?.bottom ?? 0 };
    }

    #opener(element: HTMLElement | null): HTMLElement | null {
        const stop = element?.closest<HTMLElement>(
            'button, a[href], input, textarea, [tabindex], [contenteditable="true"]',
        );
        return stop ?? (document.activeElement as HTMLElement | null);
    }
}
