import type { Link } from "../../bindings";

/** One line: two notes and each link between them. */
export interface SceneLine {
    a: string;
    b: string;
    links: Link[];
    // The number of lines that this one stands for on the map.
    weight?: number;
}
