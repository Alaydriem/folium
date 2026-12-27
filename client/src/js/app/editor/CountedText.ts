/** How much a text holds. */
export interface CountedText {
    words: number;
    // As a reader sees them, without line ends.
    characters: number;
    lines: number;
}
