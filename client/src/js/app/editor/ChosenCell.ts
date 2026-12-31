import type { InlineKind } from "./InlineKind";
import type { TableCellField } from "./TableCellField";

/** The open cell of a table while words are chosen in it, with the formats that they have. */
export interface ChosenCell {
    field: TableCellField;
    on: InlineKind[];
}
