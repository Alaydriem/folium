import type { BlockContext, Line, MarkdownConfig } from "@lezer/markdown";
import { HtmlTag } from "./HtmlTag";
import { HtmlTags } from "./HtmlTags";

/**
 * Finds the blocks of HTML in a note. The rule of Markdown itself takes any word in angle brackets
 * for a tag, and stage directions are common in notes, so only known tags start a block here.
 */
export class HtmlBlockRule {
    private static readonly NAME = "HTMLBlock";
    private static readonly PRE_END = /<\/pre\s*>/i;
    // Alone on their line these start a block too.
    private static readonly PICTURES: ReadonlySet<string> = new Set(["a", "img", "picture"]);

    static readonly config: MarkdownConfig = {
        parseBlock: [
            {
                name: "NoteHtml",
                parse: (context, line) => HtmlBlockRule.#parse(context, line),
                endLeaf: (context, line) => HtmlBlockRule.#starts(context, line, true),
            },
        ],
    };

    // Inside a list or a quote the tags stay text.
    static #starts(context: BlockContext, line: Line, interrupts: boolean): boolean {
        if (line.next !== 60 || context.parentType().name !== "Document") return false;
        const first = HtmlTag.at(line.text, line.pos);
        if (!first || first.closes) return false;
        if (HtmlTags.BLOCK.has(first.name) && first.name !== "picture") return true;
        if (interrupts || !HtmlBlockRule.PICTURES.has(first.name)) return false;
        if (first.name === "a" && !first.attributes.has("href")) return false;
        if (first.name === "img" && !first.attributes.has("src")) return false;
        let at = first.to;
        while (at < line.text.length) {
            const tag = HtmlTag.at(line.text, at);
            if (!tag && line.text[at].trim()) return false;
            at = tag?.to ?? at + 1;
        }
        return true;
    }

    static #parse(context: BlockContext, line: Line): boolean {
        if (!HtmlBlockRule.#starts(context, line, false)) return false;
        const from = context.lineStart + line.pos;
        if (HtmlTag.at(line.text, line.pos)!.name === "pre") {
            while (!HtmlBlockRule.PRE_END.test(line.text) && context.nextLine());
            context.nextLine();
        } else {
            while (line.text.trim() && context.nextLine());
        }
        context.addElement(context.elt(HtmlBlockRule.NAME, from, context.prevLineEnd()));
        return true;
    }
}
