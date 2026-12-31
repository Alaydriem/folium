import type { LinkPlace } from "../../bindings";

/** What the editor asks of the window that holds it. */
export interface EditorHost {
    openNote(path: string, options: { newTab: boolean; heading?: string }): void;
    // A page or an image, in a tab of its own.
    openFile(path: string, newTab: boolean): void;
    openWeb(address: string): void;
    // A `[[name]]` that leads to notes in notebooks, from a file that is in none.
    openPlaces?(name: string, places: LinkPlace[], newTab: boolean): void;
}
