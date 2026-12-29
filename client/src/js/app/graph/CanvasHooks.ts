/** What the person asked for on the picture. */
export interface CanvasHooks {
    // True when the tap only chose the note, so that a second tap is still to open it.
    open(path: string): boolean | void;
    // Null clears the picked line.
    pick(line: { a: string; b: string } | null): void;
    menu(event: MouseEvent, path: string): void;
    link(from: string, to: string): void;
    // A click on the handle for a new link.
    ask(from: string): void;
    // A click that hit no note, island or line.
    bare?(event: PointerEvent): void;
}
