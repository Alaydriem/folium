import type { Document } from "../../bindings";
import type { SaveQueue } from "./SaveQueue";

/** What an editor gives to the next one when its note gets another name, so no key is lost. */
export interface NoteHandOver {
    document: Document;
    queue: SaveQueue;
    anchor: number;
    head: number;
    focused: boolean;
    scrollTop: number;
    showMarks: boolean;
}
