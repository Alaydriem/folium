import type { ResolvedLink } from "../../bindings";
import type { Api } from "../services/Api";

/** Where the links of one note go. An answer is asked for once and kept until files change. */
export class LinkCache {
    #answers = new Map<string, ResolvedLink>();
    #asked = new Map<string, Promise<ResolvedLink>>();
    // Raised when files change, so that a late answer is not kept.
    #generation = 0;

    constructor(
        private readonly api: Api,
        private readonly repoId: string,
        private readonly fromPath: string,
        private readonly changed: () => void,
    ) {}

    /** The known answer. Without one it asks, and calls `changed` when the answer is there. */
    peek(raw: string): ResolvedLink | undefined {
        const known = this.#answers.get(raw);
        // A link that cannot be asked about shows as plain link text.
        if (!known) void this.resolve(raw).catch(() => {});
        return known;
    }

    resolve(raw: string): Promise<ResolvedLink> {
        const known = this.#answers.get(raw);
        if (known) return Promise.resolve(known);
        let asked = this.#asked.get(raw);
        if (!asked) {
            const generation = this.#generation;
            asked = this.api.resolveLink(this.repoId, raw, this.fromPath).then((answer) => {
                if (generation === this.#generation) {
                    this.#answers.set(raw, answer);
                    this.#asked.delete(raw);
                    this.changed();
                }
                return answer;
            });
            this.#asked.set(raw, asked);
        }
        return asked;
    }

    clear(): void {
        this.#generation += 1;
        this.#answers.clear();
        this.#asked.clear();
    }
}
