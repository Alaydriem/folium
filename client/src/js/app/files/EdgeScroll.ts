/** Moves a list at a steady speed while the pointer of a drag stays near its top or bottom. */
export class EdgeScroll {
    private static readonly ZONE = 36;
    private static readonly STEP = 8;
    private static readonly EVERY_MS = 16;

    private box: HTMLElement | null = null;
    private step = 0;
    private timer: ReturnType<typeof setInterval> | undefined;

    // `y` is the place of the pointer in the window. `inset` is the height of what lies over the
    // top of the list.
    at(box: HTMLElement, y: number, inset = 0): void {
        const { top, bottom, height } = box.getBoundingClientRect();
        // A short list keeps a middle where nothing moves.
        const zone = Math.min(EdgeScroll.ZONE, (height - inset) / 3);
        let step = 0;
        if (y >= top && y < top + inset + zone) step = -EdgeScroll.STEP;
        else if (y <= bottom && y > bottom - zone) step = EdgeScroll.STEP;
        if (!step) return this.stop();
        this.box = box;
        this.step = step;
        this.timer ??= setInterval(() => this.move(), EdgeScroll.EVERY_MS);
    }

    stop(): void {
        clearInterval(this.timer);
        this.timer = undefined;
        this.box = null;
    }

    private move(): void {
        if (!this.box?.isConnected) return this.stop();
        this.box.scrollTop += this.step;
    }
}
