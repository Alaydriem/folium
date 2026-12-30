import type { ConfirmRequest } from "./ConfirmRequest";
import type { OverlayStore } from "./OverlayStore";

/** A yes or no question. Escape and a click outside answer no. */
export class Confirm {
    #store: OverlayStore;

    constructor(store: OverlayStore) {
        this.#store = store;
    }

    ask(request: ConfirmRequest): Promise<boolean> {
        return new Promise((resolve) => {
            const id = this.#store.nextId();
            this.#store.openQuestion({
                id,
                kind: "confirm",
                title: request.title,
                body: request.body,
                action: request.action,
                cancel: request.cancel ?? "Cancel",
                danger: request.danger === true,
                value: "",
                stays: request.stays,
                sheet: this.#store.narrow,
                answer: (yes) => {
                    this.#store.closeQuestion(id);
                    resolve(yes);
                },
            });
        });
    }
}
