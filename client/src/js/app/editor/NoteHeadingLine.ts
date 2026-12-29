/** A heading of a note. */
export interface NoteHeadingLine {
    // As written, which finds the heading again.
    name: string;
    // As a reader sees it.
    label: string;
    // 1 to 6.
    level: number;
    // Of the text, where the first line is 1.
    line: number;
}
