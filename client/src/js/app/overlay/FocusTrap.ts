/** Keeps Tab inside one element. */
export class FocusTrap {
    static readonly FOCUSABLE =
        'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

    readonly element: HTMLElement;

    #onKey = (e: KeyboardEvent) => this.#key(e);

    constructor(element: HTMLElement) {
        this.element = element;
        document.addEventListener("keydown", this.#onKey, true);
    }

    destroy(): void {
        document.removeEventListener("keydown", this.#onKey, true);
    }

    // What Tab reaches: not what is taken out of its order, and not what does not show.
    #stops(): HTMLElement[] {
        return [...this.element.querySelectorAll<HTMLElement>(FocusTrap.FOCUSABLE)].filter(
            (one) => one.getAttribute("tabindex") !== "-1" && (one.checkVisibility?.() ?? true),
        );
    }

    #key(e: KeyboardEvent): void {
        if (e.key !== "Tab") return;
        const stops = this.#stops();
        if (stops.length === 0) {
            e.preventDefault();
            return;
        }
        const at = stops.indexOf(document.activeElement as HTMLElement);
        const edge = at < 0 || at === (e.shiftKey ? 0 : stops.length - 1);
        if (!edge) return;
        e.preventDefault();
        stops[e.shiftKey ? stops.length - 1 : 0].focus();
    }
}
