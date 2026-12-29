import { tick } from "svelte";
import type { Attachment } from "svelte/attachments";
import type { CardMeasures } from "./CardMeasures";
import type { CardSlice } from "./CardSlice";

/**
 * Which cards of a long grid are in the page: those on the screen, and one screen of them above
 * and below. The first card is two columns wide, so the first row holds one card less. Two
 * spacers stand for the rows that are left out, so every row after the first has one height.
 */
export class CardWindow {
    // The cards that are made while the page has no measures yet.
    private static readonly FIRST_BATCH = 48;

    static of(
        count: number,
        columns: number,
        rowHeight: number,
        firstRowHeight: number,
        gap: number,
        top: number,
        height: number,
    ): CardSlice {
        if (columns < 1 || rowHeight <= 0 || height <= 0) {
            return { from: 0, to: Math.min(count, CardWindow.FIRST_BATCH), before: 0, after: 0 };
        }
        if (count === 0) return { from: 0, to: 0, before: 0, after: 0 };
        const first = Math.max(1, columns - 1);
        const rows = 1 + Math.ceil(Math.max(0, count - first) / columns);
        const step = rowHeight + gap;
        const second = firstRowHeight + gap;
        // Where a row starts, and the first card of it.
        const start = (row: number) => (row === 0 ? 0 : second + (row - 1) * step);
        const card = (row: number) => (row === 0 ? 0 : first + (row - 1) * columns);
        const at = Math.max(0, Math.min(top, start(rows) - gap - height));
        const low = at - height;
        const high = at + 2 * height;
        const from = low < firstRowHeight ? 0 : 1 + Math.floor((low - second) / step);
        const to = high <= second ? 1 : Math.min(rows, 1 + Math.ceil((high - second) / step));
        const above = Math.max(0, Math.min(from, rows - 1));
        return {
            from: card(above),
            to: Math.min(count, card(to)),
            before: start(above),
            after: start(rows) - start(to),
        };
    }

    // The first card of the first row that starts on the screen.
    static first(measures: CardMeasures): number {
        const { columns, rowHeight, firstRowHeight, gap, top } = measures;
        if (top <= 0 || columns < 1 || rowHeight <= 0) return 0;
        const row = 1 + Math.ceil(Math.max(0, top - firstRowHeight - gap) / (rowHeight + gap));
        return Math.max(1, columns - 1) + (row - 1) * columns;
    }

    // Where the row of a card starts.
    static place(card: number, measures: CardMeasures): number {
        const { columns, rowHeight, firstRowHeight, gap } = measures;
        const first = Math.max(1, columns - 1);
        if (card < first) return 0;
        const row = 1 + Math.floor((card - first) / columns);
        return firstRowHeight + gap + (row - 1) * (rowHeight + gap);
    }

    /**
     * Tells the measures of the scrolling part that holds the grid, after each scroll and each
     * change of size. A part that is hidden has no size: it keeps what it told last, and gets its
     * place back when it shows again.
     */
    static watch(told: (measures: CardMeasures) => void): Attachment<HTMLElement> {
        return (scroller) => {
            const grid = scroller.querySelector<HTMLElement>(".grid")!;
            let top = scroller.scrollTop;
            let hidden = false;
            let rowHeight = 0;
            let firstRowHeight = 0;
            let known: CardMeasures | null = null;
            const read = () => {
                if (scroller.clientHeight === 0) {
                    hidden = true;
                    return;
                }
                if (hidden) scroller.scrollTop = top;
                hidden = false;
                top = scroller.scrollTop;
                const style = getComputedStyle(grid);
                const cards = grid.children as HTMLCollectionOf<HTMLElement>;
                // The large first card says the height of the first row only while it is there.
                if (grid.classList.contains("top") && cards[0]) {
                    firstRowHeight = cards[0].offsetHeight;
                    rowHeight = (cards[1] ?? cards[0]).offsetHeight;
                } else if (cards[0]) {
                    rowHeight = cards[0].offsetHeight;
                }
                const measures = {
                    columns: style.gridTemplateColumns.split(" ").filter(parseFloat).length,
                    rowHeight,
                    firstRowHeight,
                    gap: parseFloat(style.rowGap) || 0,
                    top,
                    height: scroller.clientHeight,
                };
                // With another number of columns, the same file stays at the top.
                const moved = !!known && known.columns !== measures.columns && known.top > 0;
                if (moved) {
                    // The first row is not there to be measured, and its old height is wrong.
                    if (!grid.classList.contains("top")) {
                        firstRowHeight = measures.firstRowHeight = rowHeight;
                    }
                    top = measures.top = CardWindow.place(CardWindow.first(known!), measures);
                }
                known = measures;
                told(measures);
                // The place can be set only when the rows have their new height.
                if (moved) void tick().then(() => (scroller.scrollTop = measures.top));
            };
            scroller.addEventListener("scroll", read, { passive: true });
            // The cards that a measure adds or removes change the size of the grid, which the
            // browser does not allow inside the report of a size: it is read one frame later.
            const sizes =
                typeof ResizeObserver === "undefined"
                    ? null
                    : new ResizeObserver(() => requestAnimationFrame(read));
            sizes?.observe(scroller);
            sizes?.observe(grid);
            return () => {
                scroller.removeEventListener("scroll", read);
                sizes?.disconnect();
            };
        };
    }
}
