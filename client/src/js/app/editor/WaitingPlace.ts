import { Transaction, type Text } from "@codemirror/state";
import type { ViewUpdate } from "@codemirror/view";
import type { DropPlace } from "./DropPlace";

/** A place in the text that stays right while files are saved and the note changes. */
export class WaitingPlace {
    readonly #ownLine: boolean;
    readonly #after: boolean;
    #place: DropPlace;
    #moved = false;
    // The person types where the chosen text was, so the link goes after those words.
    #typed = false;

    constructor(place: DropPlace) {
        this.#ownLine = typeof place !== "string" && place.ownLine === true;
        this.#after = typeof place !== "string" && place.after === true;
        this.#place = typeof place === "string" ? place : { from: place.from, to: place.to };
    }

    get place(): DropPlace {
        const place = this.#place;
        if (typeof place === "string") return place;
        const { from, to } = place;
        return { from: this.#after ? to : from, to, ownLine: this.#ownLine };
    }

    // True when the person put the cursor somewhere else, so that a late link must not take it back.
    get moved(): boolean {
        return this.#moved;
    }

    /** `side` is 1 for a link that Folium writes. It goes before what still waits here. */
    follow(update: ViewUpdate, side: -1 | 1): void {
        if (update.selectionSet && side < 0) this.#moved = true;
        if (!update.docChanged || typeof this.#place === "string") return;
        const { from, to } = this.#place;
        const { changes } = update;
        const fromDisk = update.transactions.some(
            (one) => one.annotation(Transaction.addToHistory) === false,
        );
        if (fromDisk && changes.touchesRange(from, to) === "cover") {
            const at = WaitingPlace.#sameLine(update.startState.doc, update.state.doc, to);
            if (at !== null) {
                this.#place = { from: at, to: at };
                return;
            }
        }
        // A chosen text that changed is no longer the text that the person wanted to replace.
        if (from === to || changes.touchesRange(from, to)) {
            if (from !== to) this.#typed = true;
            const at = changes.mapPos(to, this.#typed ? 1 : side);
            this.#place = { from: at, to: at };
        } else {
            this.#place = { from: changes.mapPos(from, 1), to: changes.mapPos(to, -1) };
        }
    }

    // A sync comes in as one change over all that differs, also when this line is the same in both.
    static #sameLine(before: Text, after: Text, at: number): number | null {
        const line = before.lineAt(at);
        if (!line.text.trim()) return null;
        let found: number | null = null;
        for (let number = 1; number <= after.lines; number += 1) {
            if (after.line(number).text !== line.text) continue;
            const nearer =
                found === null || Math.abs(number - line.number) < Math.abs(found - line.number);
            if (nearer) found = number;
        }
        return found === null ? null : after.line(found).from + (at - line.from);
    }
}
