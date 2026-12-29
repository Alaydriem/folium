import type { SearchHit } from "../../bindings";
import { EmbedLine } from "../editor/EmbedLine";

/** What the person took in the picker: a file of the list, or a note that is not there yet. */
export type PickerChoice =
    { kind: "hit"; hit: SearchHit; embed: boolean } | { kind: "new"; name: string };

export class PickerChoices {
    // Whether the file shows inside a note, by the rule of the lines that embed.
    static shows(hit: SearchHit): boolean {
        return hit.kind !== "Note" && !!hit.insert && EmbedLine.parse(hit.insert) !== null;
    }

    static of(hit: SearchHit, linkOnly: boolean): PickerChoice {
        return { kind: "hit", hit, embed: !linkOnly && PickerChoices.shows(hit) };
    }
}
