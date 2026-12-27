// Whether the relations have room beside a note.
export class NoteRoom {
    // The space left of the note, the narrowest note, the gap, the panel and the space right of it.
    static readonly WITH_RELATIONS = 96 + 560 + 56 + 280 + 40;

    // A page that was not measured yet counts as wide.
    static fits(width: number): boolean {
        return width === 0 || width >= NoteRoom.WITH_RELATIONS;
    }
}
