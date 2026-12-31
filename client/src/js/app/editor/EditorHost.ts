import type { LinkPlace } from "../../bindings";

/** What the editor asks of the window that holds it. */
export interface EditorHost {
    // With `beside`, the file goes to the other side of a split.
    openNote(path: string, options: { newTab: boolean; heading?: string; beside?: boolean }): void;
    // A page or an image, in a tab of its own.
    openFile(path: string, newTab: boolean, beside?: boolean): void;
    // False for a file that cannot stand on a side.
    standsBeside?(path: string): boolean;
    openWeb(address: string): void;
    // A `[[name]]` that leads to notes in notebooks, from a file that is in none.
    openPlaces?(name: string, places: LinkPlace[], newTab: boolean): void;
}
