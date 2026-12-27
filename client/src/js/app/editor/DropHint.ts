/** What a note shows while something is dragged over it. */
export interface DropHint {
    // The place in the window, from the top, of the line that shows where an embed goes. `null`
    // when the cursor in the text shows the place.
    line: number | null;
}
