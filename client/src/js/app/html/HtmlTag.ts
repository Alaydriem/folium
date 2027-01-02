import { HtmlTags } from "./HtmlTags";

/**
 * One tag in the text of a note. Words in angle brackets are common in notes, so a tag counts only
 * when its name is known and each attribute has a value, or is one that HTML writes alone.
 */
export class HtmlTag {
    private static readonly TAG =
        /<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z_:][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/iy;
    private static readonly ATTRIBUTE =
        /([a-z_:][\w.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gi;
    private static readonly BARE: ReadonlySet<string> = new Set([
        ...["open", "checked", "disabled", "controls", "autoplay", "loop", "muted", "nowrap"],
    ]);
    // An equals sign after a name with no semicolon makes it a part of a web address.
    private static readonly ENTITY = /&(?:#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*)[;=]?/gi;
    private static readonly MOST_KNOWN = 1000;
    private static readonly known = new Map<string, string>();
    private static readonly NAME = /<([a-z][a-z0-9]*)(?=[\s/>])/iy;

    private constructor(
        readonly name: string,
        // True for an end tag.
        readonly closes: boolean,
        readonly from: number,
        readonly to: number,
        readonly attributes: ReadonlyMap<string, string>,
    ) {}

    /** The tag of an element that a note can show. */
    static at(text: string, at: number): HtmlTag | null {
        const tag = HtmlTag.#read(text, at);
        return tag && HtmlTags.knows(tag.name) ? tag : null;
    }

    /**
     * Where a part ends that is never shown: a comment, an element that goes with all that is in
     * it, or a tag of which only the words stay. Gives `at` when there is none, and -1 when the
     * part has no end.
     */
    static pastHidden(text: string, at: number): number {
        if (text.startsWith("<!--", at)) return HtmlTag.#after(text, at + 2, /-->/g);
        HtmlTag.NAME.lastIndex = at;
        const name = HtmlTag.NAME.exec(text)?.[1].toLowerCase();
        if (name && HtmlTags.DROPPED.has(name) && !HtmlTags.ALONE.has(name)) {
            return HtmlTag.#after(text, at, new RegExp(`</${name}\\s*>`, "gi"));
        }
        const tag = HtmlTag.#read(text, at);
        const hidden = tag && (HtmlTags.PLAIN.has(tag.name) || HtmlTags.DROPPED.has(tag.name));
        return hidden ? tag.to : at;
    }

    /** The text with the characters that its entities stand for. */
    static decoded(text: string): string {
        if (!text.includes("&")) return text;
        return text.replace(HtmlTag.ENTITY, (entity) => {
            let sign = HtmlTag.known.get(entity);
            if (sign === undefined) {
                if (HtmlTag.known.size >= HtmlTag.MOST_KNOWN) HtmlTag.known.clear();
                HtmlTag.known.set(entity, (sign = HtmlTag.#sign(entity)));
            }
            return sign;
        });
    }

    // Only an attribute is read, by a parser that runs and loads nothing.
    static #sign(entity: string): string {
        const { body } = new DOMParser().parseFromString(`<p title="${entity}"></p>`, "text/html");
        return body.firstElementChild?.getAttribute("title") ?? entity;
    }

    static #after(text: string, from: number, end: RegExp): number {
        end.lastIndex = from;
        return end.exec(text) ? end.lastIndex : -1;
    }

    static #read(text: string, at: number): HtmlTag | null {
        HtmlTag.TAG.lastIndex = at;
        const match = HtmlTag.TAG.exec(text);
        const attributes = match && HtmlTag.#attributes(match[3]);
        if (!attributes) return null;
        const closes = match[1] !== "";
        if (closes && attributes.size > 0) return null;
        return new HtmlTag(match[2].toLowerCase(), closes, at, at + match[0].length, attributes);
    }

    // Null when a word is no attribute with a value.
    static #attributes(text: string): Map<string, string> | null {
        const found = new Map<string, string>();
        for (const match of text.matchAll(HtmlTag.ATTRIBUTE)) {
            const name = match[1].toLowerCase();
            const value = match[2] ?? match[3] ?? match[4];
            if (value === undefined && !HtmlTag.BARE.has(name)) return null;
            // The first one counts, as in a browser.
            if (!found.has(name)) found.set(name, HtmlTag.decoded(value ?? ""));
        }
        return found;
    }
}
