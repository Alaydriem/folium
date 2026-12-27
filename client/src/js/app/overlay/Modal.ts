import { FocusTrap } from "./FocusTrap";

/** A dialog: first focus, a Tab trap, and Escape. */
export class Modal {
    readonly element: HTMLElement;

    #trap: FocusTrap;
    #onKey: (e: KeyboardEvent) => void;

    constructor(element: HTMLElement, first: HTMLElement | null, close: () => void) {
        this.element = element;
        this.#trap = new FocusTrap(element);
        this.#onKey = (e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            close();
        };
        document.addEventListener("keydown", this.#onKey, true);
        (first ?? element.querySelector<HTMLElement>(FocusTrap.FOCUSABLE))?.focus();
    }

    destroy(): void {
        document.removeEventListener("keydown", this.#onKey, true);
        this.#trap.destroy();
    }
}
