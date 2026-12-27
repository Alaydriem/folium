import type { PromptRequest } from "./PromptRequest";
import type { OverlayStore } from "./OverlayStore";

/** A question for one line of text. Escape and a click outside give null. */
export class Prompt {
    #store: OverlayStore;

    constructor(store: OverlayStore) {
        this.#store = store;
    }

    // The length of the name without its extension.
    static stem(name: string): number {
        const extension = /(?<=.)\.[A-Za-z][A-Za-z0-9]{0,7}$/.exec(name);
        return extension ? extension.index : name.length;
    }

    ask(request: PromptRequest): Promise<string | null> {
        return new Promise((resolve) => {
            const id = this.#store.nextId();
            this.#store.openQuestion({
                id,
                kind: "prompt",
                title: request.title,
                body: request.body ?? "",
                action: request.action,
                cancel: request.cancel ?? "Cancel",
                danger: false,
                value: request.value,
                sheet: this.#store.narrow,
                answer: (yes, value) => {
                    this.#store.closeQuestion(id);
                    resolve(yes ? value : null);
                },
            });
        });
    }
}
