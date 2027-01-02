import type { EditorState } from "@codemirror/state";
import type { Tree } from "@lezer/common";

/**
 * What stands between `<code>` or `<pre>` and its end. A link there is only text, as it is for
 * the links that Rust reads. The parser of the note knows only whole blocks of HTML, so the tags
 * are read here.
 */
export class HtmlCode {
    private static readonly TAG =
        /<(code|pre)(?:\s+[a-z_:][\w.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>/gi;
    // The answers for a tree, so that the note is read once for each.
    private static readonly known = new WeakMap<Tree, [number, number][]>();

    // `tree` says what is Markdown code. It has to reach `at`, or a tag in a block of code far
    // down counts as a real one.
    static holds(state: EditorState, tree: Tree, at: number): boolean {
        let ranges = HtmlCode.known.get(tree);
        if (!ranges) HtmlCode.known.set(tree, (ranges = HtmlCode.#read(state, tree)));
        return ranges.some(([from, to]) => at >= from && at < to);
    }

    static #read(state: EditorState, tree: Tree): [number, number][] {
        const found: [number, number][] = [];
        const text = state.doc.toString();
        let done = 0;
        for (const match of text.matchAll(HtmlCode.TAG)) {
            const start = match.index;
            if (start < done || HtmlCode.#written(tree, text, start)) continue;
            const close = new RegExp(`</${match[1]}`, "gi");
            close.lastIndex = start;
            const end = close.exec(text);
            done = end
                ? end.index + end[0].length
                : HtmlCode.#open(text, start, start + match[0].length, match[1].toLowerCase());
            found.push([start, done]);
        }
        return found;
    }

    // True for a tag that is shown as text: in Markdown code, or with a backslash before it.
    static #written(tree: Tree, text: string, at: number): boolean {
        let slashes = 0;
        while (text[at - slashes - 1] === "\\") slashes += 1;
        if (slashes % 2 === 1) return true;
        for (let node = tree.resolveInner(at, 1); node.parent; node = node.parent) {
            if (/^(InlineCode|FencedCode|CodeBlock)$/.test(node.name)) return true;
        }
        return false;
    }

    // Where code with no end tag stops. A tag that starts its line opens a block of HTML.
    static #open(text: string, start: number, after: number, tag: string): number {
        const lead = text.slice(text.lastIndexOf("\n", start - 1) + 1, start);
        if (!/^ {0,3}$/.test(lead)) return after;
        if (tag === "pre") return text.length;
        // Another tag opens a block only when it is alone on its line, up to an empty line.
        if (!/^[ \t]*(\n|$)/.test(text.slice(after))) return after;
        const empty = /\n[ \t]*(\n|$)/g;
        empty.lastIndex = after;
        return empty.exec(text)?.index ?? text.length;
    }
}
