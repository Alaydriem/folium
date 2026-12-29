import type { SearchHit } from "../../js/bindings";
import type { SearchKind } from "./SearchKind";

export interface SearchState {
    query: string;
    kind: SearchKind;
    // In the order of the list: group by group.
    hits: SearchHit[];
    matches: number;
    notes: number;
    // The hits of each notebook that answered, by id.
    counts: Record<string, number>;
    selected: number;
    // False until every notebook in view answered a query.
    answered: boolean;
    // The notebooks in view that could not be searched.
    failed: string[];
    // No notebook in view could be searched.
    broken: boolean;
    // The folder that the search is kept inside, else empty.
    folder: string;
    titlesOnly: boolean;
}
