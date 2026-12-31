import { ChangeSet, Text } from "@codemirror/state";
import type { Document } from "../../bindings";
import type { Api } from "../services/Api";
import { MergePlace } from "./MergePlace";
import type { SaveTarget } from "./SaveTarget";
import { TextDiff } from "./TextDiff";
import { TextEdits } from "./TextEdits";

/**
 * Saves one note. Only one save or read runs at a time, so each save starts from the version that
 * the last one gave and the person's own text never comes back as a change from outside.
 */
export class SaveQueue {
    static readonly DELAY = 1000;
    // A person who types without a rest is saved this long after the first edit that is not saved.
    static readonly LIMIT = 5000;

    // The text of the file as last read or written, and its version.
    #base: Text;
    #version: string;
    // The edits since the base, not yet sent.
    #pending: ChangeSet;
    #chain: Promise<void> = Promise.resolve();
    #timer: ReturnType<typeof setTimeout> | null = null;
    // When the first edit that is not sent was made.
    #since: number | null = null;
    #target: SaveTarget;
    #path: string;

    constructor(
        private readonly api: Api,
        private readonly repoId: string,
        private readonly document: Document,
        target: SaveTarget,
    ) {
        this.#target = target;
        this.#path = document.path;
        this.#base = target.text();
        this.#version = document.version;
        this.#pending = ChangeSet.empty(this.#base.length);
    }

    get path(): string {
        return this.#path;
    }

    get dirty(): boolean {
        return !this.#pending.empty;
    }

    record(changes: ChangeSet): void {
        this.#pending = this.#pending.compose(changes);
        this.#since ??= Date.now();
        this.#target.waiting?.(true);
        this.#wait();
    }

    flush(): Promise<void> {
        this.#stop();
        return this.#queue(() => this.#write());
    }

    /** Sends nothing until the rename ends. It gives the new path, or `null` when it failed. */
    follow(renamed: Promise<string | null>): Promise<void> {
        return this.#queue(async () => {
            this.#path = (await renamed) ?? this.#path;
        });
    }

    /** Goes on with another holder of the same text. */
    attach(target: SaveTarget): void {
        this.#target = target;
        target.waiting?.(this.dirty);
    }

    serves(target: SaveTarget | null): boolean {
        return this.#target === target;
    }

    /** Reads the file again after it changed outside. A note with unsaved edits merges later. */
    reload(): Promise<void> {
        return this.#queue(async () => {
            if (this.dirty) return;
            const found = await this.api.openDocument(this.repoId, this.#path);
            if (this.dirty || found.version === this.#version) return;
            const changes = TextDiff.changes(this.#base.toString(), found.text);
            this.#target.apply(changes);
            this.#base = this.#target.text();
            this.#version = found.version;
            this.#pending = ChangeSet.empty(this.#base.length);
        });
    }

    #queue(work: () => Promise<void>): Promise<void> {
        const next = this.#chain.then(work);
        // A failed step must not stop the ones after it.
        this.#chain = next.catch(() => {});
        return next;
    }

    async #write(): Promise<void> {
        if (!this.dirty) return;
        const sent = this.#pending;
        const text = this.#target.text();
        this.#pending = ChangeSet.empty(text.length);
        this.#since = null;
        try {
            const outcome = await this.api.saveDocument(this.repoId, {
                path: this.#path,
                base_version: this.#version,
                edits: TextEdits.from(sent),
            });
            if (outcome.kind === "Saved") {
                this.#base = text;
                this.#version = outcome.version;
            } else {
                await this.#merge(text);
                if (outcome.kind === "Missing") this.#target.restored?.();
            }
            this.#target.saved?.(true);
            this.#target.waiting?.(this.dirty);
        } catch (error) {
            this.#pending = sent.compose(this.#pending);
            this.#target.saved?.(false);
            throw error;
        }
    }

    // The file changed on disk, or it is gone. Rust merges and writes; the page takes the result, and keeps what
    // was typed while it waited.
    async #merge(mine: Text): Promise<void> {
        const outcome = await this.api.mergeDocument(this.repoId, {
            path: this.#path,
            base_text: this.#base.toString(),
            my_text: mine.toString(),
            line_end: this.document.line_end,
            bom: this.document.bom,
        });
        if (outcome.kept_beside) this.#target.keptBeside?.(outcome.kept_beside);
        const placed = MergePlace.of(mine, outcome.document.text, this.#pending);
        if (!placed) {
            // The merged text stays on disk, and the text on the screen stays as typed. The next
            // save merges the two, with the text that was sent as their base. No version is like
            // the empty one, so that save cannot go straight to the file.
            this.#base = mine;
            this.#version = "";
            this.#wait();
            return;
        }
        this.#target.apply(placed.shown);
        this.#pending = placed.pending;
        this.#base = Text.of(outcome.document.text.split("\n"));
        this.#version = outcome.document.version;
        if (this.dirty) this.#wait();
    }

    #wait(): void {
        this.#stop();
        const left = (this.#since ?? Date.now()) + SaveQueue.LIMIT - Date.now();
        const delay = Math.max(0, Math.min(SaveQueue.DELAY, left));
        // A failed save is shown by the report, and the next edit tries again.
        this.#timer = setTimeout(() => void this.flush().catch(() => {}), delay);
    }

    #stop(): void {
        if (this.#timer !== null) clearTimeout(this.#timer);
        this.#timer = null;
    }
}
