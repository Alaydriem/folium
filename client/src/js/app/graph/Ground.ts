import type { Point } from "./Point";

/** The circle of one notebook, behind its notes. */
export interface Ground {
    // The id of the notebook.
    id: string;
    center: Point;
    radius: number;
}
