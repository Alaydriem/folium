import type { Readable } from "svelte/store";
import { Menu, type MenuEntry } from "./Menu";
import type { MenuAbout } from "./MenuState";
import type { OverlayStore } from "./OverlayStore";

/** Opens a menu for a right-click, a held finger, the Menu key or Shift+F10. */
export class ContextMenu {
    // Between a button and the menu under it.
    private static readonly GAP = 4;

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
        const { below, ...shown } = about;
        const box = below ? element?.getBoundingClientRect() : undefined;
        const under = box && {
            left: box.left - host.left,
            top: box.bottom + ContextMenu.GAP - host.top,
        };
        const id = this.#store.nextId();
        const opened = this.#store.openMenu(
            {
                ...shown,
                under,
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

    // For lines that come from a list that may not be read yet: the open menu takes the new
    // lines when the list changes.
    follow(
        event: MouseEvent | PointerEvent | KeyboardEvent,
        title: string,
        lines: Readable<MenuEntry[]>,
        about: MenuAbout = {},
    ): number | null {
        let id: number | null = null;
        let first: MenuEntry[] = [];
        // A store gives its value at once, and that one opens the menu.
        const stop = lines.subscribe((entries) => {
            if (id === null) first = entries;
            else this.#store.relist(id, Menu.arrange(entries));
        });
        id = this.open(event, title, first, {
            ...about,
            onclose: () => {
                stop();
                about.onclose?.();
            },
        });
        if (id === null) stop();
        return id;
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
