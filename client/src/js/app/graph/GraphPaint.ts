import type { Point } from "./Point";

/** What to draw on top of the plain graph. */
export interface GraphPaint {
    // The open note: in the accent, larger, with a halo.
    ringed: string | null;
    // Its lines show in the accent, and the notes that are not near it fade.
    lit: string | null;
    // One line that was picked, by its two notes.
    picked: { a: string; b: string } | null;
    // The note that shows the handle for a new link.
    handle: string | null;
    // A new link that the pointer is drawing.
    drawing: { from: string; to: Point } | null;
    // Leaves the ground open, so that what is behind the picture shows.
    clear?: boolean;
    // On a phone, a name that is wider than its folder circle stands under it, and no two of
    // these names overlap.
    apart?: boolean;
    // True while the picture moves. A large graph is then drawn in a simpler way.
    moving?: boolean;
}
