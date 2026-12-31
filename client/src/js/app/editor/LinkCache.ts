import type { ResolvedLink } from "../../bindings";
import type { Api } from "../services/Api";
import { EmbedLine } from "./EmbedLine";

/** Where the links of one note go. An answer is asked for once and kept until files change. */
export class LinkCache {
    // An address that names no file: a web or mail address, or a heading alone.
    private static readonly ELSEWHERE = /^<?(#|\/\/|[^/#>\s"']*:|www\.)/i;

    #answers = new Map<string, ResolvedLink>();
    #asked = new Map<string, Promise<ResolvedLink>>();
    // The links whose last answer named no file. It outlives `clear`.
    #gone = new Set<string>();
    // The links that were asked whether their file is gone.
    #watched = new Set<string>();
    #flips = 0;
    // How many moves of files run. Until the last one ends, the answers stay as they are.
    #held = 0;
    // The links that were asked about since the answers were forgotten: what the note shows now.
    #shown = new Set<string>();
    // Of those, the gone ones at the start of a move. An older answer can be of an address that
    // an Undo writes back.
    #kept = new Set<string>();
    // Raised when files change, so that a late answer is not kept.
    #generation = 0;

    constructor(
        private readonly api: Api,
        private readonly repoId: string,
        private fromPath: string,
        // `flipped` is true when a file is gone, or back, since the last answer for its link.
        private readonly changed: (flipped: boolean) => void,
    ) {}

    /** How many times a file was found gone, or back. */
    get flips(): number {
        return this.#flips;
    }

    /** The known answer. Without one it asks, and calls `changed` when the answer is there. */
    peek(raw: string): ResolvedLink | undefined {
        const known = this.#answers.get(raw);
        // A link that cannot be asked about shows as plain link text.
        if (!known && !this.#held) void this.resolve(raw).catch(() => {});
        return known;
    }

    /**
     * True when the link names a file that is not there. While the answer is on its way, it says
     * what the last answer said, so that a note does not jump each time files change.
     */
    isGone(raw: string): boolean {
        if (!LinkCache.#namesFile(raw)) return false;
        this.#watched.add(raw);
        this.#shown.add(raw);
        if (this.#held) return this.#kept.has(raw);
        const answer = this.peek(raw);
        return answer ? LinkCache.#missing(raw, answer) : this.#gone.has(raw);
    }

    resolve(raw: string): Promise<ResolvedLink> {
        const known = this.#answers.get(raw);
        if (known) return Promise.resolve(known);
        let asked = this.#asked.get(raw);
        if (!asked) {
            const generation = this.#generation;
            asked = this.api.resolveLink(this.repoId, raw, this.fromPath).then((answer) => {
                // In the middle of a move a file has its new name before the links have it, so
                // such an answer says nothing about what is gone.
                if (this.#held) this.#asked.delete(raw);
                else if (generation === this.#generation) {
                    this.#answers.set(raw, answer);
                    const missing = LinkCache.#missing(raw, answer);
                    const flipped = missing !== this.#gone.has(raw);
                    if (missing) this.#gone.add(raw);
                    else this.#gone.delete(raw);
                    this.#asked.delete(raw);
                    if (flipped) this.#flips += 1;
                    this.changed(flipped);
                }
                return answer;
            });
            this.#asked.set(raw, asked);
        }
        return asked;
    }

    /**
     * Keeps the answers while files move. What it gives ends this, with the path that the note has
     * then, and the links are asked once more.
     */
    hold(): (fromPath: string) => void {
        if (!this.#held) {
            this.#kept = new Set([...this.#shown].filter((raw) => this.#gone.has(raw)));
        }
        this.#held += 1;
        return (fromPath) => {
            this.#held -= 1;
            this.fromPath = fromPath;
            this.clear();
        };
    }

    /** Forgets the answers, and asks again where a gone file is shown, also out of sight. */
    clear(): void {
        if (this.#held) return;
        this.#generation += 1;
        this.#shown.clear();
        this.#answers.clear();
        this.#asked.clear();
        for (const raw of this.#watched) void this.resolve(raw).catch(() => {});
    }

    // A note in a notebook is there to open, also for a file that is in none. An embed shows
    // only a file beside its note.
    static #missing(raw: string, answer: ResolvedLink): boolean {
        if (answer.path) return false;
        if (answer.places.length === 0) return true;
        const name = raw
            .replace(/^!?\[\[|\]\]$/g, "")
            .split(/[|#]/)[0]
            .trim();
        return EmbedLine.IMAGE.test(name) || EmbedLine.PAGE.test(name);
    }

    // `raw` is a whole link, or a web address of an embed.
    static #namesFile(raw: string): boolean {
        const wiki = /^!?\[\[(.*)\]\]$/.exec(raw);
        if (wiki) {
            const target = wiki[1].split(/\\?\||#/)[0].trim();
            return target !== "" && !target.includes("://");
        }
        const open = raw.lastIndexOf("](");
        const address = open < 0 ? raw : raw.slice(open + 2, -1).trim();
        return address !== "" && address !== "<>" && !LinkCache.ELSEWHERE.test(address);
    }
}
