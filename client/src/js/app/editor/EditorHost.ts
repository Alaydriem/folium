/** What the editor asks of the window that holds it. */
export interface EditorHost {
    openNote(path: string, options: { newTab: boolean; heading?: string }): void;
    // A page or an image, in a tab of its own.
    openFile(path: string, newTab: boolean): void;
    openWeb(address: string): void;
}
