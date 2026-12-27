import type { LinkChoice } from "../../bindings";

/** What the link picker shows. */
export interface PickerState {
    // Where the `[[` starts.
    from: number;
    query: string;
    choices: LinkChoice[];
    // The selected row. The row after the choices makes a new note.
    selected: number;
}
