import { HtmlTags } from "./HtmlTags";

/**
 * One tag in the text of a note. Words in angle brackets are common in notes, so a tag counts only
 * when its name is known and each attribute has a value, or is `open`.
 */
export class HtmlTag {
    private static readonly TAG =
        /<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z_:][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/iy;
    private static readonly ATTRIBUTE =
        /([a-z_:][\w.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gi;
    // What holds no tags of its own, up to its end.
    private static readonly SKIPPED =
        /<!--|<(script|style|iframe|object|svg|math|template|noscript|form|textarea|select|button)(?=[\s/>])/iy;

    private constructor(
        readonly name: string,
        // True for an end tag.
        readonly closes: boolean,
        readonly from: number,
        readonly to: number,
        readonly attributes: ReadonlyMap<string, string>,
    ) {}

    static at(text: string, at: number): HtmlTag | null {
        HtmlTag.TAG.lastIndex = at;
        const match = HtmlTag.TAG.exec(text);
        if (!match) return null;
        const name = match[2].toLowerCase();
        const closes = match[1] !== "";
        const attributes = HtmlTags.knows(name) ? HtmlTag.#attributes(match[3]) : null;
        if (!attributes || (closes && attributes.size > 0)) return null;
        return new HtmlTag(name, closes, at, at + match[0].length, attributes);
    }

    /** True when each known element in the text has its end. */
    static allClosed(text: string): boolean {
        const open: string[] = [];
        for (let at = text.indexOf("<"); at >= 0; at = text.indexOf("<", at)) {
            HtmlTag.SKIPPED.lastIndex = at;
            const skipped = HtmlTag.SKIPPED.exec(text);
            if (skipped) {
                const end = HtmlTag.#end(text, at + skipped[0].length, skipped[1]);
                if (end === null) return false;
                at = end;
                continue;
            }
            const tag = HtmlTag.at(text, at);
            at = tag?.to ?? at + 1;
            if (!tag || HtmlTags.ALONE.has(tag.name)) continue;
            if (!tag.closes) open.push(tag.name);
            else if (open.pop() !== tag.name) return false;
        }
        return open.length === 0;
    }

    static #end(text: string, from: number, name: string | undefined): number | null {
        const end = name ? new RegExp(`</${name}\\s*>`, "gi") : /-->/g;
        end.lastIndex = from;
        return end.exec(text) ? end.lastIndex : null;
    }

    // Null when a word is no attribute with a value.
    static #attributes(text: string): Map<string, string> | null {
        const found = new Map<string, string>();
        for (const match of text.matchAll(HtmlTag.ATTRIBUTE)) {
            const name = match[1].toLowerCase();
            const value = match[2] ?? match[3] ?? match[4];
            if (value === undefined && name !== "open") return null;
            // The first one counts, as in a browser.
            if (!found.has(name)) found.set(name, HtmlTag.#decoded(value ?? ""));
        }
        return found;
    }

    static #decoded(value: string): string {
        if (!value.includes("&")) return value;
        // A parsed document runs no script and loads nothing.
        const source = `<p title="${value.replaceAll('"', "&quot;")}"></p>`;
        const { body } = new DOMParser().parseFromString(source, "text/html");
        return body.firstElementChild?.getAttribute("title") ?? value;
    }
}
