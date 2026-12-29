import type { Point } from "./Point";

/** A pointer that is down on the picture. */
export interface Press {
    kind: "pan" | "node" | "link";
    path: string | null;
    line: { a: string; b: string } | null;
    // From the pointer to the middle of the dot, so that a dot does not jump to the pointer.
    grip: Point;
    // Where the dot was when the pointer came down.
    place: Point | null;
    start: Point;
    last: Point;
    moved: boolean;
}
