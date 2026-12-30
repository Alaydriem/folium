/** One live page over its note. */
export interface EmbedFrame {
    target: string;
    // The file that the target leads to.
    path: string;
    // Which of the pages of its file in the note, from 0.
    ordinal: number;
    element: HTMLElement;
    close: () => void;
    // When it was last on the screen, as a count.
    seen: number;
}
