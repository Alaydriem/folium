// What the page says about its grid of cards, in CSS pixels.
export interface CardMeasures {
    columns: number;
    rowHeight: number;
    firstRowHeight: number;
    gap: number;
    // How far it is scrolled, and how high the part is that shows.
    top: number;
    height: number;
}
