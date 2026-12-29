import type { SimulationNodeDatum } from "d3-force";
import type { SwayPlace } from "./SwayPlace";

export interface SwayNode extends SimulationNodeDatum, SwayPlace {
    // The room that it keeps from the others.
    room: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
}
