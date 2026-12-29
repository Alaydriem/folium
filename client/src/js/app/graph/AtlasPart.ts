import type { GraphManager } from "./GraphManager";

/** One notebook of a picture with several. */
export interface AtlasPart {
    id: string;
    name: string;
    manager: GraphManager;
}
