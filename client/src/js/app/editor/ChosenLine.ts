import type { Line } from "@codemirror/state";

/** A line of the selection, and the part of its words that is selected. */
export interface ChosenLine {
    line: Line;
    from: number;
    to: number;
    // Where the words start, after the marks of a heading, a list, a box or a quote.
    text: number;
}
