import { HtmlTag } from "./HtmlTag";
import { HtmlTags } from "./HtmlTags";

/** One element of HTML in a line of text: a pair of tags with what is between them, or one tag. */
export class HtmlInline {
    // No paragraph is longer, and the cost grows with the square of the tags.
    private static readonly LONGEST = 20_000;
    private static readonly LOOKS: Readonly<Record<string, string>> = {
        strong: "cm-strong",
        b: "cm-strong",
        em: "cm-em",
        i: "cm-em",
        del: "cm-strike",
        s: "cm-strike",
        code: "cm-inline-code",
        kbd: "cm-kbd",
        sub: "cm-sub",
        sup: "cm-sup",
    };

    private constructor(
        readonly tag: HtmlTag,
        readonly from: number,
        readonly to: number,
        readonly textFrom: number,
        readonly textTo: number,
    ) {}

    /**
     * The elements of a line, in the order of their start. `plain` says where tags are only text,
     * as in code. A tag with no partner is none.
     */
    static find(text: string, plain: (at: number) => boolean): HtmlInline[] {
        if (text.length > HtmlInline.LONGEST) return [];
        const found: HtmlInline[] = [];
        const open: HtmlTag[] = [];
        for (let at = text.indexOf("<"); at >= 0; at = text.indexOf("<", at)) {
            const tag = plain(at) ? null : HtmlTag.at(text, at);
            at = tag?.to ?? at + 1;
            if (!tag || !HtmlTags.INLINE.has(tag.name)) continue;
            if (HtmlTags.ALONE.has(tag.name)) {
                if (!tag.closes) found.push(new HtmlInline(tag, tag.from, tag.to, tag.to, tag.to));
            } else if (!tag.closes) {
                open.push(tag);
            } else {
                const start = open.findLastIndex((other) => other.name === tag.name);
                if (start < 0) continue;
                // What was opened in between and has no end is only text.
                const [first] = open.splice(start);
                found.push(new HtmlInline(first, first.from, tag.to, first.to, tag.from));
            }
        }
        return found.sort((one, other) => one.from - other.from);
    }

    /** The class that gives the words their look, or nothing. */
    get look(): string {
        return HtmlInline.LOOKS[this.tag.name] ?? "";
    }

    /** True where the text is a tag of this element, and not what is between its tags. */
    marks(at: number): boolean {
        return (at >= this.from && at < this.textFrom) || (at >= this.textTo && at < this.to);
    }
}
