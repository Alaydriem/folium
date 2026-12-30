import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { FlushRegistry } from "../../components/shell/FlushRegistry";
import type { LostTextEntry } from "./LostTextEntry";
import type { Confirm } from "./overlay/Confirm";
import { AppStore } from "./services/AppStore";

/**
 * Text of a note that is not on disk. The store keeps it until the person answers the question, so
 * that it is offered again when Folium ended first.
 */
export class LostText {
    private static readonly KEY = "lost_text";

    // One change of the store at a time, and one question at a time: a question that opens
    // answers the one before it.
    private writing: Promise<unknown> = Promise.resolve();
    private asking: Promise<unknown> = Promise.resolve();

    constructor(
        private readonly flushes: Pick<FlushRegistry, "register">,
        private readonly confirm: Pick<Confirm, "ask">,
        private readonly show: () => Promise<void>,
        // Whether something else is open now, which then has closed the question.
        private readonly replaced: () => boolean,
    ) {}

    offer(repoId: string, path: string, title: string, text: string): Promise<void> {
        const entry = { id: crypto.randomUUID(), repoId, title, text };
        return this.ask(
            entry,
            path,
            this.change((all) => [...all, entry]),
        );
    }

    /** Offers what was never answered. Call once, at the start. */
    async again(): Promise<void> {
        const store = await AppStore.load();
        const kept = (await store.get<LostTextEntry[]>(LostText.KEY)) ?? [];
        await Promise.all(kept.map((entry) => this.ask(entry, "", Promise.resolve())));
    }

    private ask(entry: LostTextEntry, path: string, stored: Promise<unknown>): Promise<void> {
        let done!: () => void;
        const answered = new Promise<void>((resolve) => (done = resolve));
        // Whoever saves all waits for the answer: Folium does not end or ask over this question.
        const release = this.flushes.register(
            () => ({ tabId: "", repoId: entry.repoId, path }),
            () => {
                void this.show().catch(() => {});
                return answered;
            },
        );
        const turn = this.asking.then(async () => {
            // A store that cannot be written must not keep the question away.
            await stored.catch((error) => this.report(error));
            const copy = await this.confirm.ask({
                title: `${entry.title} was not saved`,
                body: "Folium could not write the file. Copy the text now, or the last changes are lost.",
                action: "Copy text",
                cancel: "Leave it",
                stays: true,
            });
            if (copy) await navigator.clipboard.writeText(entry.text);
            else if (this.replaced()) return;
            await this.change((all) => all.filter((one) => one.id !== entry.id)).catch((error) =>
                this.report(error),
            );
        });
        this.asking = turn.catch(() => {});
        return turn.finally(() => {
            release();
            done();
        });
    }

    private change(to: (all: LostTextEntry[]) => LostTextEntry[]): Promise<unknown> {
        const next = this.writing.then(async () => {
            const store = await AppStore.load();
            const all = (await store.get<LostTextEntry[]>(LostText.KEY)) ?? [];
            await store.set(LostText.KEY, to(all));
            await store.save();
        });
        this.writing = next.catch(() => {});
        return next;
    }

    // The error of the store only: never the text or its title.
    private report(error: unknown): Promise<void> {
        return warn("a text that was not saved could not be kept", { error: String(error) });
    }
}
