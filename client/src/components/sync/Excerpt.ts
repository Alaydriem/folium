import type { ExcerptPart } from "./ExcerptPart";

// The lines of each side that the other side does not have.
export interface Excerpt {
    mine: ExcerptPart[][];
    other: ExcerptPart[][];
    more: boolean;
}
