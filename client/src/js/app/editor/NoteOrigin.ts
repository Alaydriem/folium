import { Annotation } from "@codemirror/state";

/** Where a change of a note came from. */
export class NoteOrigin {
    // Marks a change that came from the disk, which is not saved back.
    static readonly fromDisk = Annotation.define<boolean>();
}
