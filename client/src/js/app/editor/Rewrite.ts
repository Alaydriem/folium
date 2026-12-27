/** One change as it must be made, with the place of the cursor after it. */
export interface Rewrite {
    from: number;
    to: number;
    insert: string;
    // A position in the text after this change alone.
    cursor: number;
    carry?: { at: number; close: number; mark: string };
}
