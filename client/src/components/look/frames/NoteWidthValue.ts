export interface NoteWidthValue {
    // "fill" gives a note all the room of its page.
    choice: "fill" | "fixed";
    // The width of a fixed note. It stays while the note fills the window.
    px: number;
}
