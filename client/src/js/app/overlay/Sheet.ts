import { CoverDrag } from "./CoverDrag";
import { FocusTrap } from "./FocusTrap";

/**
 * A bottom sheet: it holds the focus, and a drag down dismisses it. A finger that starts in the
 * top strip always drags it. In the content, the first move decides: down from the top drags the
 * sheet, and every other move scrolls.
 */
export class Sheet {
    // The height of the strip that holds the handle.
    static readonly HANDLE = 44;

    // A press on one of these selects text or moves a value.
    static readonly OWN_DRAG = "input, select, textarea, [contenteditable]";

    readonly element: HTMLElement;

    #close: () => void;
    #trap: FocusTrap;
    #startX = 0;
    #startY = 0;
    #offset = 0;
    #dragging = false;
    #handle = false;
    // The one finger or mouse that the sheet follows.
    #pointer = 0;
    // A finger is down, and it may still drag the sheet.
    #pressed = false;

    constructor(element: HTMLElement, close: () => void) {
        this.element = element;
        this.#close = close;
        this.#trap = new FocusTrap(element);
        element.addEventListener("pointerdown", this.#down);
        element.addEventListener("pointermove", this.#move);
        element.addEventListener("pointerup", this.#up);
        element.addEventListener("pointercancel", this.#cancel);
        element.addEventListener("touchmove", this.#touch, { passive: false });
    }

    destroy(): void {
        this.#trap.destroy();
        this.element.removeEventListener("pointerdown", this.#down);
        this.element.removeEventListener("pointermove", this.#move);
        this.element.removeEventListener("pointerup", this.#up);
        this.element.removeEventListener("pointercancel", this.#cancel);
        this.element.removeEventListener("touchmove", this.#touch);
    }

    #down = (e: PointerEvent): void => {
        // A new first finger starts fresh: the end of the last press can be lost.
        if (this.#pressed && !e.isPrimary) return;
        const target = e.target as HTMLElement;
        this.#handle = e.clientY - this.element.getBoundingClientRect().top < Sheet.HANDLE;
        if (!this.#handle && (target.closest(Sheet.OWN_DRAG) || !this.#atTop(target))) return;
        this.#pressed = true;
        this.#pointer = e.pointerId;
        this.#dragging = false;
        this.#startX = e.clientX;
        this.#startY = e.clientY;
        this.#offset = 0;
    };

    // Whether nothing between the finger and the sheet is scrolled down.
    #atTop(target: HTMLElement): boolean {
        for (let one: HTMLElement | null = target; one; one = one.parentElement) {
            if (!CoverDrag.canStart(one.scrollTop)) return false;
            if (one === this.element) break;
        }
        return true;
    }

    #move = (e: PointerEvent): void => {
        if (!this.#pressed || e.pointerId !== this.#pointer) return;
        // A mouse that was released outside of the sheet, before the sheet took it.
        if (e.pointerType === "mouse" && e.buttons === 0) {
            this.#reset();
            return;
        }
        const dy = e.clientY - this.#startY;
        if (!this.#dragging) {
            if (!CoverDrag.isDrag(dy)) return;
            this.#dragging = true;
            // Taken only now: a capture at the press would take the tap from a button.
            try {
                this.element.setPointerCapture(e.pointerId);
            } catch {
                // A synthetic event has no live pointer.
            }
        }
        this.#offset = CoverDrag.offset(dy);
        this.element.style.transform = `translateY(${this.#offset}px)`;
    };

    // A touch that is not stopped here starts a scroll, and the browser then takes the pointer.
    #touch = (e: TouchEvent): void => {
        if (!this.#pressed) return;
        const dx = e.touches[0].clientX - this.#startX;
        const dy = e.touches[0].clientY - this.#startY;
        if (!this.#handle && !this.#dragging) {
            if (dx === 0 && dy === 0) return;
            if (dy <= Math.abs(dx)) {
                this.#pressed = false;
                return;
            }
        }
        if (e.cancelable) e.preventDefault();
    };

    #up = (e: PointerEvent): void => {
        if (!this.#pressed || e.pointerId !== this.#pointer) return;
        // Moves can be dropped while the page is busy, so the lift is where the drag ends.
        const travelled = this.#dragging ? CoverDrag.offset(e.clientY - this.#startY) : 0;
        this.#reset();
        if (CoverDrag.dismisses(travelled)) this.#close();
    };

    // The browser took the pointer: spring back, because the drag was not finished.
    #cancel = (e: PointerEvent): void => {
        if (e.pointerId === this.#pointer) this.#reset();
    };

    #reset = (): void => {
        this.#pressed = false;
        this.#dragging = false;
        this.#offset = 0;
        this.element.style.transform = "";
    };
}
