/** Turns copied rich text into Markdown. */
export class HtmlToMarkdown {
    // Without one of these the text has no format worth keeping, and the plain text is better.
    private static readonly RICH =
        "h1,h2,h3,h4,h5,h6,strong,b,em,i,del,s,a[href],ul,ol,table,pre,blockquote,code,img";

    static convert(html: string): string | null {
        // A parsed document runs no script and loads nothing.
        const body = new DOMParser().parseFromString(html, "text/html").body;
        if (!body.querySelector(HtmlToMarkdown.RICH)) return null;
        const text = HtmlToMarkdown.#children(body)
            .replace(/[ \t]+\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
        return text || null;
    }

    static #children(element: Node): string {
        return Array.from(element.childNodes, (child) => HtmlToMarkdown.#node(child)).join("");
    }

    static #node(node: Node): string {
        if (node.nodeType === Node.TEXT_NODE) {
            const text = node.textContent ?? "";
            if (!text.trim() && text.includes("\n")) return "";
            return text.replace(/\s+/g, " ");
        }
        if (!(node instanceof Element)) return "";
        const tag = node.tagName.toLowerCase();
        const inner = () => HtmlToMarkdown.#children(node);
        const block = (text: string) => `\n\n${text}\n\n`;
        switch (tag) {
            case "script":
            case "style":
                return "";
            case "br":
                return "\n";
            case "hr":
                return block("---");
            case "h1":
            case "h2":
            case "h3":
            case "h4":
            case "h5":
            case "h6":
                return block(`${"#".repeat(Number(tag[1]))} ${inner().trim()}`);
            case "strong":
            case "b":
                // Some editors wrap the whole copy in a `b` that is not bold.
                if ((node as HTMLElement).style.fontWeight === "normal") return inner();
                return HtmlToMarkdown.#wrap(inner(), "**");
            case "em":
            case "i":
                return HtmlToMarkdown.#wrap(inner(), "*");
            case "del":
            case "s":
                return HtmlToMarkdown.#wrap(inner(), "~~");
            case "code":
                return HtmlToMarkdown.#wrap(node.textContent ?? "", "`");
            case "pre":
                return block("```\n" + (node.textContent ?? "").replace(/\n$/, "") + "\n```");
            case "a": {
                const address = node.getAttribute("href") ?? "";
                const label = inner().trim();
                if (!/^(https?|mailto|folium):/i.test(address)) return label;
                // A space ends an address, unless it stands between angle brackets.
                const to = /\s/.test(address) ? `<${address}>` : address;
                return `[${label || address}](${to})`;
            }
            case "img": {
                const address = node.getAttribute("src") ?? "";
                if (!/^https?:/i.test(address)) return node.getAttribute("alt") ?? "";
                return `![${node.getAttribute("alt") ?? ""}](${address})`;
            }
            case "ul":
            case "ol":
                return HtmlToMarkdown.#list(node, tag === "ol");
            case "blockquote":
                return block(inner().trim().replace(/^/gm, "> "));
            case "table":
                return block(HtmlToMarkdown.#table(node));
            case "p":
            case "div":
            case "section":
            case "article":
                return block(inner().trim());
            default:
                return inner();
        }
    }

    // Space stays outside the marks, where Markdown needs it.
    static #wrap(text: string, mark: string): string {
        const [, before, middle, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
        return middle ? `${before}${mark}${middle}${mark}${after}` : text;
    }

    static #list(list: Element, ordered: boolean): string {
        const items = Array.from(list.children).filter((child) => child.tagName === "LI");
        const lines = items.map((item, index) => {
            const mark = ordered ? `${index + 1}. ` : "- ";
            const text = HtmlToMarkdown.#children(item)
                .trim()
                .replace(/\n{2,}/g, "\n");
            return mark + text.replace(/\n/g, `\n${" ".repeat(mark.length)}`);
        });
        const nested = list.parentElement?.closest("li") !== null;
        return nested ? `\n${lines.join("\n")}` : `\n\n${lines.join("\n")}\n\n`;
    }

    static #table(table: Element): string {
        const rows = Array.from(table.querySelectorAll("tr"), (row) =>
            Array.from(row.children, (cell) =>
                HtmlToMarkdown.#children(cell).replace(/\s+/g, " ").trim().replaceAll("|", "\\|"),
            ),
        );
        if (rows.length === 0) return "";
        const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
        const divider = rows[0].map(() => "---");
        return [line(rows[0]), line(divider), ...rows.slice(1).map(line)].join("\n");
    }
}
