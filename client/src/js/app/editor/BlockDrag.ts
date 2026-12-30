import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { EdgeScroll } from "../files/EdgeScroll";
import { BlockLines } from "./BlockLines";
import { BlockMove } from "./BlockMove";

/**
 * A block of a note that a mouse or a finger drags. A dashed frame shows where it goes, and
 * another one what moves. The text itself stays still until the drop.
 */
export class BlockDrag {
    // A press that moves less is no drag.
    private static readonly SLOP = 4;

    readonly #scroll = new EdgeScroll();
    readonly #from: { x: number; y: number };
    readonly #state: EditorState;
    readonly #scroller: HTMLElement | null;
    #y: number;
    #above: number | null = null;
    #frames: { source: HTMLElement; target: HTMLElement } | null = null;

    private constructor(
        private readonly view: EditorView,
        private readonly move: BlockMove,
        private readonly press: PointerEvent,
    ) {
        this.#from = { x: press.clientX, y: press.clientY };
        this.#y = press.clientY;
        this.#state = view.state;
        this.#scroller = BlockDrag.#scrollerOf(view.dom);
        this.#listen(true);
    }

    static start(view: EditorView, move: BlockMove, press: PointerEvent): void {
        new BlockDrag(view, move, press);
    }

    /** Makes a drag handle of an element. `move` gives its block at the time of the press. */
    static handle(element: HTMLElement, view: EditorView, move: () => BlockMove | null): void {
        element.addEventListener("pointerdown", (event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            // What lies under the handle would answer a held finger with a menu.
            event.stopPropagation();
            const block = move();
            if (block) BlockDrag.start(view, block, event);
        });
        element.addEventListener("contextmenu", (event) => {
            event.preventDefault();
            event.stopPropagation();
        });
    }

    #listen(on: boolean): void {
        const set = on ? window.addEventListener : window.removeEventListener;
        set.call(window, "pointermove", this.#moved as EventListener, true);
        set.call(window, "pointerup", this.#dropped as EventListener, true);
        set.call(window, "pointercancel", this.#lost as EventListener, true);
        set.call(window, "keydown", this.#key as EventListener, true);
        // The place under a still pointer changes when the note scrolls.
        set.call(window, "scroll", this.#scrolled, true);
    }

    #moved = (event: PointerEvent): void => {
        if (event.pointerId !== this.press.pointerId) return;
        this.#y = event.clientY;
        const way = Math.hypot(event.clientX - this.#from.x, event.clientY - this.#from.y);
        if (!this.#frames && way <= BlockDrag.SLOP) return;
        this.#frames ??= this.#open();
        if (this.#scroller) this.#scroll.at(this.#scroller, event.clientY);
        this.#show();
    };

    #scrolled = (): void => {
        if (this.#frames) this.#show();
    };

    #dropped = (event: PointerEvent): void => {
        if (event.pointerId !== this.press.pointerId) return;
        const above = this.#frames ? this.#above : null;
        this.#end();
        const { view } = this;
        // A change from another device came in between, so the place can be another one.
        if (above === null || view.state.doc !== this.#state.doc) return;
        const change = this.move.to(view.state, above);
        if (!change) return;
        view.dispatch(change);
        // The keyboard of a phone stays away.
        if (event.pointerType !== "touch") view.focus();
    };

    #lost = (event: PointerEvent): void => {
        if (event.pointerId === this.press.pointerId) this.#end();
    };

    #key = (event: KeyboardEvent): void => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        this.#end();
    };

    #end(): void {
        this.#listen(false);
        this.#scroll.stop();
        this.#frames?.source.remove();
        this.#frames?.target.remove();
        this.#frames = null;
        this.view.dom.classList.remove("cm-moving");
    }

    #open(): { source: HTMLElement; target: HTMLElement } {
        const { dom } = this.view;
        // The editor stays while the pressed block can scroll out of it, and a page that lies in
        // the note does not take the pointer.
        dom.setPointerCapture?.(this.press.pointerId);
        dom.classList.add("cm-moving");
        const make = (name: string) => {
            const frame = dom.appendChild(document.createElement("div"));
            frame.className = name;
            frame.setAttribute("aria-hidden", "true");
            return frame;
        };
        return { source: make("cm-move-source"), target: make("cm-move-target") };
    }

    #show(): void {
        const { view } = this;
        const { source, target } = this.#frames!;
        if (view.state.doc !== this.#state.doc) return this.#end();
        this.#above = this.#place();
        this.#put(source, this.#top(this.move.first), this.#bottom(this.move.last));
        const change = this.#above === null ? null : this.move.to(view.state, this.#above);
        target.hidden = !change;
        if (!change) return;
        const [top, bottom] = this.#room(this.#above!);
        target.classList.toggle("cm-move-line", top === bottom);
        this.#put(target, top, bottom);
    }

    // The number of the line that the block goes under, or null when it is not known.
    #place(): number | null {
        const { doc } = this.view.state;
        const height = this.#y - this.view.documentTop;
        const { from } = this.view.lineBlockAtHeight(height);
        const lines = BlockMove.together(this.view.state, doc.lineAt(from).number);
        if (!lines) return null;
        // The fields at the top of a note stay there.
        if (lines.first === 0) return lines.last;
        const middle = (this.#top(lines.first) + this.#bottom(lines.last)) / 2;
        return height < middle ? lines.first - 1 : lines.last;
    }

    // An empty line at the place takes the frame. Without one, both edges are the same.
    #room(above: number): [number, number] {
        const { doc } = this.view.state;
        for (const number of [above, above + 1]) {
            if (number < 1 || number > doc.lines) continue;
            if (BlockLines.empty(doc.line(number).text)) {
                return [this.#top(number), this.#bottom(number)];
            }
        }
        const edge = above > 0 ? this.#bottom(above) : 0;
        return [edge, edge];
    }

    #top(number: number): number {
        return this.view.lineBlockAt(this.view.state.doc.line(number).from).top;
    }

    #bottom(number: number): number {
        return this.view.lineBlockAt(this.view.state.doc.line(number).from).bottom;
    }

    #put(frame: HTMLElement, top: number, bottom: number): void {
        const { view } = this;
        const base = view.documentTop - view.dom.getBoundingClientRect().top;
        frame.style.top = `${base + top}px`;
        frame.style.height = `${bottom - top}px`;
    }

    static #scrollerOf(element: HTMLElement): HTMLElement | null {
        for (let box = element.parentElement; box; box = box.parentElement) {
            if (/^(auto|scroll)$/.test(getComputedStyle(box).overflowY)) return box;
        }
        return null;
    }
}
