import type { SearchHit } from "../../js/bindings";
import type { SearchKind } from "./SearchKind";

export interface SearchState {
    query: string;
    scope: "repo" | "all";
    kind: SearchKind;
    // Names first.
    hits: SearchHit[];
    matches: number;
    notes: number;
    selected: number;
    // False until a query was answered.
    answered: boolean;
    failed: boolean;
}
