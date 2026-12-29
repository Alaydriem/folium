import type { Point } from "./Point";

/** Where one note rests, and how much room it takes. */
export interface SwayPlace {
    path: string;
    radius: number;
    home: Point;
    // The open circle that holds it.
    inside?: string;
}
