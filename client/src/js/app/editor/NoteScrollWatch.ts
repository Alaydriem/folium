/** Calls `measure` when a note scrolls or changes its height, at most one time for each frame. */
export class NoteScrollWatch {
    #scroller: HTMLElement;
    #measure: () => void;
    #sizes: ResizeObserver;
    #frame = 0;
    #soon = () => this.soon();

    // `scroller` is the part that scrolls, with the page on its first child.
    constructor(scroller: HTMLElement, measure: () => void) {
        this.#scroller = scroller;
        this.#measure = measure;
        scroller.addEventListener("scroll", this.#soon, { passive: true });
        // The height of the note changes with its text and its pictures.
        this.#sizes = new ResizeObserver(this.#soon);
        this.#sizes.observe(scroller);
        if (scroller.firstElementChild) this.#sizes.observe(scroller.firstElementChild);
        this.soon();
    }

    soon(): void {
        this.#frame ||= requestAnimationFrame(() => {
            this.#frame = 0;
            this.#measure();
        });
    }

    destroy(): void {
        this.#scroller.removeEventListener("scroll", this.#soon);
        this.#sizes.disconnect();
        cancelAnimationFrame(this.#frame);
    }
}
