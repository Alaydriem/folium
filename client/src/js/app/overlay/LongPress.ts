import type { Lift } from "./Lift";

/**
 * A finger held on one element. It swallows the click and the browser menu that the same
 * touch would otherwise give. With `lift` it presses when the finger leaves, and a move after
 * the hold drags.
 */
export class LongPress {
    static readonly DELAY = 500;
    static readonly SLOP = 10;

    readonly element: HTMLElement;

    #onPress: (event: PointerEvent) => void;
    #lift: Lift | undefined;
    // The finger that holds a lifted row, with the event of its start.
    #held: { down: PointerEvent; dragging: boolean } | null = null;
    // Stays until the next press, for the touch events that come after the pointer left.
    #lifted = false;
    #pointer = 0;
    #timer: ReturnType<typeof setTimeout> | null = null;
    #start = { x: 0, y: 0 };
    #touching = false;

    constructor(element: HTMLElement, onPress: (event: PointerEvent) => void, lift?: Lift) {
        this.element = element;
        this.#onPress = onPress;
        this.#lift = lift;
        // A listener that is added after the touch began cannot stop its scroll.
        if (lift) {
            element.addEventListener("touchmove", this.#touchMove, { passive: false });
            element.addEventListener("touchend", this.#touchEnd, { passive: false });
        }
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
        this.#cancel();
        this.#selectable(true);
        this.element.removeEventListener("touchmove", this.#touchMove);
        this.element.removeEventListener("touchend", this.#touchEnd);
        this.element.removeEventListener("pointerdown", this.#down);
        this.element.removeEventListener("pointermove", this.#move);
        this.element.removeEventListener("pointerup", this.#end);
        this.element.removeEventListener("pointercancel", this.#end);
        this.element.removeEventListener("contextmenu", this.#menu, true);
    }

    #down = (e: PointerEvent): void => {
        // A second finger leaves the held row alone.
        if (this.#held && !e.isPrimary) return;
        this.#stop();
        this.#cancel();
        this.#lifted = false;
        this.#touching = e.pointerType !== "mouse" && e.isPrimary;
        if (!this.#touching) return;
        this.#selectable(false);
        this.#start = { x: e.clientX, y: e.clientY };
        this.#pointer = e.pointerId;
        this.#timer = setTimeout(() => this.#fire(e), LongPress.DELAY);
    };

    #move = (e: PointerEvent): void => {
        if (this.#timer && this.#travel(e) > LongPress.SLOP) this.#stop();
    };

    #travel(e: PointerEvent): number {
        return Math.hypot(e.clientX - this.#start.x, e.clientY - this.#start.y);
    }

    // The window is watched, because the finger goes over other rows and the list scrolls.
    #follow(on: boolean): void {
        const set = on ? window.addEventListener : window.removeEventListener;
        set.call(window, "pointermove", this.#drag as EventListener, true);
        set.call(window, "pointerup", this.#drop as EventListener, true);
        set.call(window, "pointercancel", this.#lost as EventListener, true);
    }

    #drag = (e: PointerEvent): void => {
        const held = this.#held;
        if (!held || e.pointerId !== this.#pointer) return;
        held.dragging ||= this.#travel(e) > LongPress.SLOP;
        if (held.dragging) this.#lift!.move(e);
    };

    #drop = (e: PointerEvent): void => {
        const held = this.#held;
        if (!held || e.pointerId !== this.#pointer) return;
        this.#letGo();
        if (held.dragging) return this.#lift!.drop(e);
        this.#lift!.cancel();
        this.#onPress(held.down);
    };

    #lost = (e: PointerEvent): void => {
        if (e.pointerId === this.#pointer) this.#cancel();
    };

    #letGo(): void {
        this.#held = null;
        this.#follow(false);
        this.#selectable(true);
    }

    #cancel(): void {
        if (!this.#held) return;
        this.#letGo();
        this.#lift!.cancel();
    }

    // The page must not scroll with the finger that drags.
    #touchMove = (e: Event): void => {
        if (this.#held) e.preventDefault();
    };

    // No mouse events follow the finger, which would press what lies under it.
    #touchEnd = (e: Event): void => {
        if (this.#lifted) e.preventDefault();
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
        if (this.#timer) this.#fire(e as PointerEvent);
    };

    // The hold is long enough.
    #fire(e: PointerEvent): void {
        this.#stop();
        window.addEventListener("click", this.#click, true);
        window.addEventListener("pointerdown", this.#release, true);
        if (!this.#lift) return this.#onPress(e);
        this.#held = { down: e, dragging: false };
        this.#lifted = true;
        this.#follow(true);
        navigator.vibrate?.(10);
        this.#lift.start(e);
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
