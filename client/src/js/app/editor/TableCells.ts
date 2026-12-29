// One cell of a line. The slot is all between its two bars; from and to hold its text.
export interface TableSpan {
    slotFrom: number;
    slotTo: number;
    from: number;
    to: number;
}

export interface TableParts {
    indent: number;
    // The length of the line without the space at its end.
    end: number;
    leading: boolean;
    trailing: boolean;
    cells: TableSpan[];
}

/** The cells of one table line, and their text with the inline marks shown as formats. */
export class TableCells {
    private static readonly INLINE =
        /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(~~[^~]+~~)|(!?\[\[[^\]]+\]\])|(\[[^\]]+\]\((?=[^)])(?:<[^<>]*>)?(?:[^()]|\([^()]*\))*\))/g;

    // Where the cells of a line are. A bar separates two cells unless a backslash escapes it, which
    // is what the Markdown parser reads.
    static parts(line: string): TableParts {
        const start = line.length - line.trimStart().length;
        const end = line.trimEnd().length;
        const bars: number[] = [];
        let escaped = false;
        for (let at = start; at < end; at += 1) {
            if (line[at] === "|" && !escaped) bars.push(at);
            escaped = !escaped && line[at] === "\\";
        }
        const leading = bars[0] === start;
        const trailing = bars.at(-1) === end - 1 && !(leading && bars.length === 1);
        const edges = [start - 1, ...bars, end];
        const cells: TableSpan[] = [];
        for (let index = leading ? 1 : 0; index < edges.length - (trailing ? 2 : 1); index += 1) {
            const slotFrom = edges[index] + 1;
            const slotTo = edges[index + 1];
            const slot = line.slice(slotFrom, slotTo);
            const text = slot.trim();
            // An empty cell has its text one space in, when there is room.
            const from = text
                ? slotFrom + slot.length - slot.trimStart().length
                : slotFrom + (slot.length > 1 ? 1 : 0);
            cells.push({ slotFrom, slotTo, from, to: from + text.length });
        }
        return { indent: start, end, leading, trailing, cells };
    }

    static split(line: string): string[] {
        return TableCells.parts(line).cells.map(({ from, to }) =>
            line.slice(from, to).replaceAll("\\|", "|"),
        );
    }

    // `gone` says whether a whole link names a file that is not there.
    static render(cell: string, into: HTMLElement, gone?: (raw: string) => boolean): void {
        let last = 0;
        for (const match of cell.matchAll(TableCells.INLINE)) {
            into.append(cell.slice(last, match.index));
            const piece = TableCells.#piece(match);
            // Where a link starts in the text of the cell, for a click on it.
            if (piece.className === "cm-link") {
                piece.dataset.at = String(match.index);
                const raw = match[0].replace(/^!/, "").replaceAll("\\|", "|");
                if (gone?.(raw)) piece.classList.add("cm-link-missing");
            }
            into.append(piece);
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
