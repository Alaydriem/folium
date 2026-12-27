/** The cells of one table line, and their text with the inline marks shown as formats. */
export class TableCells {
    private static readonly INLINE =
        /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(~~[^~]+~~)|(!?\[\[[^\]]+\]\])|(\[[^\]]+\]\([^)]+\))/g;

    static split(line: string): string[] {
        const inner = line
            .trim()
            .replace(/^\|/, "")
            .replace(/(?<!\\)\|$/, "");
        return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll("\\|", "|"));
    }

    static render(cell: string, into: HTMLElement): void {
        let last = 0;
        for (const match of cell.matchAll(TableCells.INLINE)) {
            into.append(cell.slice(last, match.index));
            into.append(TableCells.#piece(match));
            last = match.index + match[0].length;
        }
        into.append(cell.slice(last));
    }

    static #piece(match: RegExpMatchArray): HTMLElement {
        const [text, code, strong, emphasis, strike, wiki] = match;
        const element = document.createElement("span");
        if (code) {
            element.className = "cm-inline-code";
            element.textContent = text.slice(1, -1);
        } else if (strong) {
            element.className = "cm-strong";
            element.textContent = text.slice(2, -2);
        } else if (emphasis) {
            element.className = "cm-em";
            element.textContent = text.slice(1, -1);
        } else if (strike) {
            element.className = "cm-strike";
            element.textContent = text.slice(2, -2);
        } else if (wiki) {
            element.className = "cm-link";
            const [target, label] = text.replace(/^!?\[\[|\]\]$/g, "").split("|");
            element.textContent = label ?? target.slice(target.lastIndexOf("/") + 1);
        } else {
            element.className = "cm-link";
            element.textContent = text.slice(1, text.indexOf("]("));
        }
        return element;
    }
}
