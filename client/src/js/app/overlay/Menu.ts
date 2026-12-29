import { MENU_DIVIDER, type MenuEntry } from "./MenuEntry";
import type { MenuHooks } from "./MenuHooks";
import type { MenuItem } from "./MenuItem";
import type { MenuSize } from "./MenuSize";

export { MENU_DIVIDER, type MenuEntry } from "./MenuEntry";
export type { MenuItem } from "./MenuItem";
export type { MenuSection } from "./MenuSection";

/**
 * Keys, pointer highlight and outside press for an open menu. The root holds one
 * `[data-menu-level]` element for each list that shows.
 */
export class Menu {
    // Space kept between a menu and the edge of its host.
    static readonly MARGIN = 12;

    static readonly ITEMS = '[role^="menuitem"]:not([aria-disabled="true"])';

    readonly root: HTMLElement;

    #hooks: MenuHooks;
    #onKey = (e: KeyboardEvent) => this.#key(e);
    #onResize = () => this.#hooks.close();
    #onOutside = (e: PointerEvent) => {
        if (!this.root.contains(e.target as Node)) this.#hooks.close();
    };
    #onMove = (e: PointerEvent) => {
        const item = (e.target as HTMLElement).closest<HTMLElement>(Menu.ITEMS);
        if (item && item !== document.activeElement) item.focus({ preventScroll: true });
    };

    // `outside` is false for a sheet, which closes through its scrim.
    constructor(root: HTMLElement, hooks: MenuHooks, outside = true) {
        this.root = root;
        this.#hooks = hooks;
        document.addEventListener("keydown", this.#onKey, true);
        if (outside) {
            document.addEventListener("pointerdown", this.#onOutside, true);
            // A popover is placed once, so a new window size leaves it in the wrong place.
            window.addEventListener("resize", this.#onResize);
        }
        root.addEventListener("pointermove", this.#onMove);
    }

    // The entries with section and divider kept, and red items moved to the end.
    static arrange(entries: MenuEntry[]): MenuEntry[] {
        const red = entries.filter((e) => Menu.isItem(e) && e.danger === true);
        const rest = entries.filter((e) => !(Menu.isItem(e) && e.danger === true));
        const tidy = rest.filter(
            (e, i) => e !== MENU_DIVIDER || (i > 0 && rest[i - 1] !== MENU_DIVIDER),
        );
        while (tidy.at(-1) === MENU_DIVIDER) tidy.pop();
        if (red.length === 0) return tidy;
        return tidy.length === 0 ? red : [...tidy, MENU_DIVIDER, ...red];
    }

    static isItem(entry: MenuEntry): entry is MenuItem {
        return entry !== MENU_DIVIDER && !("section" in entry);
    }

    // Opens down and right of the point, and flips to the other side at an edge.
    static place(
        point: { x: number; y: number },
        size: MenuSize,
        bounds: MenuSize,
    ): { left: number; top: number } {
        return {
            left: Menu.#axis(point.x, point.x, size.width, bounds.width),
            top: Menu.#axis(point.y, point.y, size.height, bounds.height),
        };
    }

    // Under a button. It moves to the left to stay in the window, and never covers the button:
    // a list that is higher than the room scrolls in itself.
    static below(
        under: { left: number; top: number },
        width: number,
        bounds: MenuSize,
    ): { left: number; top: number; height: number } {
        const last = bounds.width - width - Menu.MARGIN;
        return {
            left: Math.max(Menu.MARGIN, Math.min(under.left, last)),
            top: under.top,
            height: bounds.height - under.top - Menu.MARGIN,
        };
    }

    // A submenu sits right of its row, or left of it when the right side has no room. It
    // slides up from the bottom edge, so it stays beside the row.
    static beside(
        row: { left: number; right: number; top: number },
        size: MenuSize,
        bounds: MenuSize,
    ): { left: number; top: number } {
        return {
            left: Menu.#axis(row.right, row.left, size.width, bounds.width),
            top: Math.max(
                Menu.MARGIN,
                Math.min(row.top, bounds.height - size.height - Menu.MARGIN),
            ),
        };
    }

    static #axis(after: number, before: number, length: number, limit: number): number {
        const max = limit - length - Menu.MARGIN;
        let start = after;
        if (start > max) start = before - length;
        return Math.max(Menu.MARGIN, Math.min(start, max));
    }

    // A list that marks the row of what is open starts there, with that row in the middle.
    focusFirst(): void {
        const items = this.#items(this.#levels().at(-1));
        const current = items.find((item) => item.dataset.current !== undefined);
        const item = current ?? items[0];
        item?.focus({ preventScroll: true });
        if (current) this.#reveal(current, true);
    }

    destroy(): void {
        document.removeEventListener("keydown", this.#onKey, true);
        document.removeEventListener("pointerdown", this.#onOutside, true);
        window.removeEventListener("resize", this.#onResize);
        this.root.removeEventListener("pointermove", this.#onMove);
    }

    #levels(): HTMLElement[] {
        return [...this.root.querySelectorAll<HTMLElement>("[data-menu-level]")];
    }

    #items(level: HTMLElement | undefined): HTMLElement[] {
        return level ? [...level.querySelectorAll<HTMLElement>(Menu.ITEMS)] : [];
    }

    #key(e: KeyboardEvent): void {
        if (e.key === "Escape") {
            this.#take(e);
            if (!this.#hooks.back()) this.#hooks.close();
            return;
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const active = document.activeElement as HTMLElement;
        const items = this.#items(
            this.#levels().find((level) => level.contains(active)) ?? this.#levels().at(-1),
        );
        const at = items.indexOf(active);
        let next: number | null = null;
        if (e.key === "ArrowDown") next = at + 1;
        else if (e.key === "ArrowUp") next = at < 0 ? -1 : at - 1;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = -1;
        else if (e.key === "ArrowRight") {
            this.#take(e);
            if (active.getAttribute("aria-haspopup") === "menu") active.click();
            return;
        } else if (e.key === "ArrowLeft") {
            this.#take(e);
            this.#hooks.back();
            return;
        } else if (e.key === "Tab") {
            // In a sheet the focus trap owns Tab.
            if (this.root.querySelector('[aria-modal="true"]')) return;
            this.#take(e);
            this.#hooks.close();
            return;
        } else if (e.key.length === 1 && e.key !== " ") {
            next = this.#typed(items, at, e.key);
        }
        if (next === null || items.length === 0) return;
        this.#take(e);
        const item = items[(next + items.length) % items.length];
        item.focus({ preventScroll: true });
        this.#reveal(item, false);
    }

    // Scrolls only the list. `scrollIntoView` would also move what is around it, such as the
    // window under a sheet that still slides in.
    #reveal(item: HTMLElement, middle: boolean): void {
        let list = item.parentElement;
        while (list && list !== this.root && list.scrollHeight <= list.clientHeight) {
            list = list.parentElement;
        }
        if (!list || list.scrollHeight <= list.clientHeight) return;
        const row = item.getBoundingClientRect();
        const view = list.getBoundingClientRect();
        if (middle) list.scrollTop += row.top + row.height / 2 - (view.top + view.height / 2);
        else if (row.top < view.top) list.scrollTop -= view.top - row.top;
        else if (row.bottom > view.bottom) list.scrollTop += row.bottom - view.bottom;
    }

    #typed(items: HTMLElement[], at: number, letter: string): number | null {
        const wanted = letter.toLocaleLowerCase();
        for (let step = 1; step <= items.length; step++) {
            const i = (Math.max(at, -1) + step) % items.length;
            if (items[i].textContent?.trim().toLocaleLowerCase().startsWith(wanted)) return i;
        }
        return null;
    }

    #take(e: KeyboardEvent): void {
        e.preventDefault();
        e.stopPropagation();
    }
}
