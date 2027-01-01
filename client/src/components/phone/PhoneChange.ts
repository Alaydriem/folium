import type { NoteChangeManager } from "../../js/app/editor/NoteChangeManager";

/** What the bars of a phone need of the note in use: its change and the way to show it. */
export interface PhoneChange {
    // The note, as `NoteGraphRequests.key` names it.
    key: string;
    manager: NoteChangeManager;
    // Shows the change, with nothing of the note over it.
    show: () => void;
}
