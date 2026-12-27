import type { SimulationNodeDatum } from "d3-force";
import type { Point } from "./Point";

export interface SimNode extends SimulationNodeDatum {
    path: string;
    radius: number;
    anchor: Point;
    x: number;
    y: number;
}
