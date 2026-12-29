/** One dash for a part of a note. */
export interface NoteMark {
    // The first line of the part.
    line: number;
    // Of its heading, or 0 for text.
    level: number;
}
