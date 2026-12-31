import type { Snippet } from "svelte";
import { get, writable, type Readable, type Writable } from "svelte/store";
import type { LinkAnswer, LinkPlace } from "../../bindings";
import type { Panel } from "../overlay/Panel";
import type { QuestionState } from "../overlay/QuestionState";

type Several = Extract<LinkAnswer, { kind: "Several" }>;

/** The question which notebook a link means. At most one is open. */
export class LinkQuestion {
    private readonly store: Writable<Several | null> = writable(null);
    // What the open question asks.
    public readonly asked: Readable<Several | null> = { subscribe: this.store.subscribe };

    private settle: ((place: LinkPlace | null) => void) | null = null;
    // Ends the wait for a question that must stay.
    private drop: (() => void) | null = null;

    // The content is read late, because the page makes it after this.
    constructor(
        private readonly panel: Panel,
        private readonly question: Readable<QuestionState | null>,
        private readonly content: () => Snippet,
    ) {}

    // Null when the question closed with no choice.
    ask(answer: Several): Promise<LinkPlace | null> {
        this.close();
        return new Promise((resolve) => {
            if (get(this.question)?.stays) this.wait(answer, resolve);
            else this.open(answer, resolve);
        });
    }

    choose(place: LinkPlace): void {
        this.end(place);
        this.panel.close();
    }

    // Only its own panel: any other one that opened has closed this question already.
    close(): void {
        this.drop?.();
        if (this.settle) this.panel.close();
    }

    private open(answer: Several, resolve: (place: LinkPlace | null) => void): void {
        this.store.set(answer);
        this.panel.open({
            label: `Which ${answer.notebook || "note"}?`,
            content: this.content(),
            ask: true,
            onclose: () => this.end(null),
        });
        // Set after the panel opened, so that what it replaces cannot answer this one.
        this.settle = resolve;
    }

    // A panel that opens answers the open question with no, which can throw work away.
    private wait(answer: Several, resolve: (place: LinkPlace | null) => void): void {
        let later: ReturnType<typeof setTimeout> | undefined;
        const stop = this.question.subscribe((now) => {
            clearTimeout(later);
            if (now?.stays) return;
            // Later, because the one who asked takes an open panel for the end of its question.
            later = setTimeout(() => {
                this.drop = null;
                stop();
                this.open(answer, resolve);
            });
        });
        this.drop = () => {
            this.drop = null;
            clearTimeout(later);
            stop();
            resolve(null);
        };
    }

    private end(place: LinkPlace | null): void {
        const settle = this.settle;
        this.settle = null;
        settle?.(place);
    }
}
