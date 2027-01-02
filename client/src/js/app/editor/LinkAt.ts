import type { EditorState } from "@codemirror/state";
import { HtmlInline } from "../html/HtmlInline";
import { HtmlLink } from "../html/HtmlLink";
import { EmbedBlocks } from "./EmbedBlocks";
import { ParsedState } from "./ParsedState";

/** The link at a position of the text, if there is one. */
export class LinkAt {
    private constructor(
        readonly from: number,
        readonly to: number,
        // The whole link, as Rust reads it, or a web address.
        readonly raw: string,
        readonly label: string,
        readonly web: boolean,
    ) {}

    /** The link as it reads in a table, where a bar in its text has a backslash before it. */
    unescaped(): LinkAt {
        const raw = this.raw.replaceAll("\\|", "|");
        // A link in brackets has its label after the first bar, which can hold bars too.
        const bar = raw.indexOf("|");
        const label =
            raw.startsWith("[[") && bar >= 0
                ? raw.slice(bar + 1, -2)
                : this.label.replaceAll("\\|", "|");
        return new LinkAt(this.from, this.to, raw, label, this.web);
    }

    static find(state: EditorState, position: number): LinkAt | null {
        const line = state.doc.lineAt(position);
        for (const match of line.text.matchAll(/\[\[([^\[\]\n]+)\]\]/g)) {
            const from = line.from + match.index;
            const to = from + match[0].length;
            if (position < from || position > to) continue;
            const [target, label] = match[1].split("|");
            const shown = label ?? target.slice(target.lastIndexOf("/") + 1);
            return new LinkAt(from, to, match[0], shown, false);
        }
        const html = LinkAt.#html(state, line.from, line.text, position);
        if (html) return html;
        const tree = ParsedState.tree(state);
        if (!tree) return null;
        for (let node = tree.resolveInner(position, 1); node.parent;) {
            if (node.name === "Link" || node.name === "URL" || node.name === "Autolink") {
                const address = node.name === "URL" ? node : node.getChild("URL");
                if (address) {
                    const whole = node.name === "URL" && node.parent.name === "Link";
                    const outer = whole ? node.parent : node;
                    // An address with spaces stands between angle brackets, which are no part of it.
                    const written = state.sliceDoc(address.from, address.to);
                    const target = written.replace(/^<(folium:.*)>$/i, "$1");
                    const web = /^([a-z][a-z0-9+.-]+:|www\.)/i.test(target);
                    const text = state.sliceDoc(outer.from, outer.to);
                    const label = /^\[([^\]]*)\]/.exec(text)?.[1] ?? target;
                    return new LinkAt(outer.from, outer.to, web ? target : text, label, web);
                }
            }
            node = node.parent;
        }
        return null;
    }

    // An `a` of HTML around the position.
    static #html(state: EditorState, start: number, text: string, position: number): LinkAt | null {
        if (!/<a\s/i.test(text)) return null;
        for (const element of HtmlInline.find(text, (at) =>
            EmbedBlocks.inCode(state, start + at),
        )) {
            const { tag, from, to, textFrom, textTo } = element;
            if (tag.name !== "a" || position < start + from || position > start + to) continue;
            const label = HtmlLink.label(text.slice(textFrom, textTo));
            const link = HtmlLink.of(tag.attributes.get("href") ?? "", label);
            if (link) return new LinkAt(start + from, start + to, link.raw, link.label, link.web);
        }
        return null;
    }
}
