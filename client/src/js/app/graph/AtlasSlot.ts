import type { GraphView } from "./GraphView";
import type { Point } from "./Point";

/** One notebook on a picture of several: its own view, and where it is. */
export interface AtlasSlot {
    id: string;
    view: GraphView;
    // What the circle was measured for.
    shape: string | null;
    middle: Point;
    radius: number;
    // From the places of the view to those of the picture.
    offset: Point;
}
