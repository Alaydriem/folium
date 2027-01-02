/** The HTML that a note can show. All that is not here is left out of the page. */
export class HtmlTags {
    static readonly BLOCK: ReadonlySet<string> = new Set([
        ...["div", "p", "center", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li"],
        ...["blockquote", "pre", "hr", "table", "thead", "tbody", "tfoot", "tr", "th", "td"],
        ...["caption", "details", "summary", "picture"],
    ]);

    static readonly INLINE: ReadonlySet<string> = new Set([
        ...["a", "img", "br", "strong", "b", "em", "i", "del", "s", "code", "kbd"],
        ...["sub", "sup", "span"],
    ]);

    // Of these the tag goes and the words stay. Any other name in angle brackets is words itself.
    static readonly PLAIN: ReadonlySet<string> = new Set([
        ...["section", "article", "header", "footer", "main", "nav", "aside", "figure"],
        ...["figcaption", "font", "big", "small", "u", "ins", "strike", "tt", "samp", "var"],
        ...["mark", "abbr", "cite", "q", "dfn", "time", "address", "label", "nobr", "wbr"],
        ...["dl", "dt", "dd", "colgroup", "col", "source", "video", "audio", "track"],
        ...["html", "body", "ruby", "rt", "rp", "bdi", "bdo", "fieldset", "legend", "marquee"],
    ]);

    // These go with all that is in them.
    static readonly DROPPED: ReadonlySet<string> = new Set([
        ...["script", "style", "iframe", "object", "embed", "svg", "math", "template"],
        ...["noscript", "form", "input", "textarea", "select", "button"],
    ]);

    // Elements with no end tag.
    static readonly ALONE: ReadonlySet<string> = new Set(["img", "br", "hr", "input", "embed"]);

    static knows(name: string): boolean {
        return HtmlTags.BLOCK.has(name) || HtmlTags.INLINE.has(name);
    }
}
