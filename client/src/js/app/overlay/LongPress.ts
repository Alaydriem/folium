/**
 * A finger held on one element. It swallows the click and the browser menu that the same
 * touch would otherwise give.
 */
export class LongPress {
    static readonly DELAY = 500;
    static readonly SLOP = 10;

    readonly element: HTMLElement;

    #onPress: (event: PointerEvent) => void;
    #timer: ReturnType<typeof setTimeout> | null = null;
    #start = { x: 0, y: 0 };
    #touching = false;

    constructor(element: HTMLElement, onPress: (event: PointerEvent) => void) {
        this.element = element;
        this.#onPress = onPress;
        element.addEventListener("pointerdown", this.#down);
        element.addEventListener("pointermove", this.#move);
        element.addEventListener("pointerup", this.#end);
        element.addEventListener("pointercancel", this.#end);
        element.addEventListener("contextmenu", this.#menu, true);
    }

    // A click guard that is already set stays, and the next press removes it: the row can
    // go away before the finger lifts.
    destroy(): void {
        this.#stop();
        this.#selectable(true);
        this.element.removeEventListener("pointerdown", this.#down);
        this.element.removeEventListener("pointermove", this.#move);
        this.element.removeEventListener("pointerup", this.#end);
        this.element.removeEventListener("pointercancel", this.#end);
        this.element.removeEventListener("contextmenu", this.#menu, true);
    }

    #down = (e: PointerEvent): void => {
        this.#stop();
        this.#touching = e.pointerType !== "mouse" && e.isPrimary;
        if (!this.#touching) return;
        this.#selectable(false);
        this.#start = { x: e.clientX, y: e.clientY };
        this.#timer = setTimeout(() => this.#press(e), LongPress.DELAY);
    };

    #move = (e: PointerEvent): void => {
        if (!this.#timer) return;
        const travel = Math.hypot(e.clientX - this.#start.x, e.clientY - this.#start.y);
        if (travel > LongPress.SLOP) this.#stop();
    };

    #end = (): void => {
        this.#stop();
        this.#selectable(true);
    };

    // Lifting the finger clicks whatever is under it by then, which can be a row of the
    // menu that just opened. So the window is watched, not the pressed element.
    #click = (e: MouseEvent): void => {
        // A key gives a click too, and that one is meant.
        if (e.detail === 0) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.#release();
    };

    #release = (): void => {
        window.removeEventListener("click", this.#click, true);
        window.removeEventListener("pointerdown", this.#release, true);
    };

    // Some webviews raise their own `contextmenu` for a held finger, before or after the
    // timer. The press answers it, so it must not open a second menu.
    #menu = (e: MouseEvent): void => {
        if (!this.#touching) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (this.#timer) this.#press(e as PointerEvent);
    };

    #press(e: PointerEvent): void {
        this.#stop();
        window.addEventListener("click", this.#click, true);
        window.addEventListener("pointerdown", this.#release, true);
        this.#onPress(e);
    }

    // A held finger would also select the text of the row, with handles over the menu.
    #selectable(on: boolean): void {
        for (const name of ["user-select", "-webkit-user-select"]) {
            if (on) this.element.style.removeProperty(name);
            else this.element.style.setProperty(name, "none");
        }
    }

    #stop(): void {
        if (this.#timer) clearTimeout(this.#timer);
        this.#timer = null;
    }
}
