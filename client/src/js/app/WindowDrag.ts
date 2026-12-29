/**
 * A bar by which a computer moves its window. The free space of the bar, its padding too, is a
 * drag region of Tauri. A press on a button of the bar moves the window once the mouse travels,
 * and then it clicks nothing.
 */
export class WindowDrag {
    // The travel in pixels from which a press is a drag.
    static readonly SLOP = 5;

    constructor(private readonly start: () => unknown) {}

    // Makes an element such a bar, for `{@attach}`.
    readonly bar = (element: HTMLElement): (() => void) => {
        let button: HTMLElement | null = null;
        let dragged: HTMLElement | null = null;
        let from = { x: 0, y: 0 };

        const stop = (): void => {
            button = null;
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", stop);
            window.removeEventListener("pointercancel", stop);
        };
        const release = (): void => {
            dragged?.removeAttribute("data-dragged");
            dragged = null;
            window.removeEventListener("click", click, true);
            window.removeEventListener("pointerdown", release, true);
        };
        // The system takes the mouse for the drag: the release and the click come late or never.
        // A click of a key has no detail, and that one is meant.
        const click = (event: MouseEvent): void => {
            if (event.detail === 0) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            release();
        };
        const move = (event: PointerEvent): void => {
            if (!button) return;
            if ((event.buttons & 1) === 0) return stop();
            const travel = Math.hypot(event.clientX - from.x, event.clientY - from.y);
            if (travel < WindowDrag.SLOP) return;
            dragged = button;
            // The button can stay pressed to the eye and keep the focus.
            dragged.setAttribute("data-dragged", "");
            dragged.blur();
            stop();
            window.addEventListener("click", click, true);
            window.addEventListener("pointerdown", release, true);
            this.start();
        };
        const down = (event: PointerEvent): void => {
            stop();
            if (event.pointerType !== "mouse" || event.button !== 0 || !event.isPrimary) return;
            // Tauri takes a press on the free space by itself, and leaves the buttons out.
            button = (event.target as Element).closest("button");
            if (!button) return;
            from = { x: event.clientX, y: event.clientY };
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", stop);
            window.addEventListener("pointercancel", stop);
        };

        element.setAttribute("data-tauri-drag-region", "deep");
        element.addEventListener("pointerdown", down);
        return () => {
            stop();
            element.removeAttribute("data-tauri-drag-region");
            element.removeEventListener("pointerdown", down);
        };
    };
}
