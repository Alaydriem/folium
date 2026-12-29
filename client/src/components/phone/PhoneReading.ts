/** Where the reader of the note on a phone is, for the bar over it. */
export interface PhoneReading {
    // Of the note, as `NoteGraphRequests.key` gives it.
    key: string;
    // The heading that the top line is under, or "" above the first.
    heading: string;
    // The note has headings.
    headings: boolean;
    // The part that is read, from 0 to 1.
    part: number;
}
