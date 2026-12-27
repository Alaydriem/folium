/** What the person asked for on the picture. */
export interface CanvasHooks {
    open(path: string): void;
    // Null clears the picked line.
    pick(line: { a: string; b: string } | null): void;
    menu(event: MouseEvent, path: string): void;
    link(from: string, to: string): void;
    // A click on the handle for a new link.
    ask(from: string): void;
}
