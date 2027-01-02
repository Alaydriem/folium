import { HtmlDrawing } from "../html/HtmlDrawing";
import type { HtmlDrawingOwner } from "../html/HtmlDrawingOwner";
import { HtmlInline } from "../html/HtmlInline";
import { HtmlLink } from "../html/HtmlLink";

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

    /** The HTML in the text of a cell. A tag in code is only text. */
    static html(cell: string): HtmlInline[] {
        if (!cell.includes("<")) return [];
        const code = [...cell.matchAll(/`[^`]+`/g)].map(
            (match) => [match.index, match.index + match[0].length] as const,
        );
        return HtmlInline.find(cell, (at) => code.some(([from, to]) => at >= from && at < to));
    }

    /**
     * Draws the text of a cell. `gone` says whether a whole link names a file that is not there.
     * Without an `owner`, a picture of HTML shows its words.
     */
    static render(
        cell: string,
        into: HTMLElement,
        gone?: (raw: string) => boolean,
        owner?: HtmlDrawingOwner,
    ): void {
        const html = TableCells.html(cell);
        // The part of the cell from one place to another.
        const draw = (from: number, to: number, inside: HTMLElement): void => {
            let at = from;
            while (at < to) {
                const match = TableCells.#next(cell, at, to);
                const element = html.find((found) => found.from >= at && found.to <= to);
                if (element && (!match || element.from <= match.index)) {
                    inside.append(cell.slice(at, element.from));
                    const made = TableCells.#element(element, cell, gone, owner);
                    if (made instanceof HTMLElement) draw(element.textFrom, element.textTo, made);
                    inside.append(made);
                    at = element.to;
                } else if (match) {
                    inside.append(cell.slice(at, match.index));
                    inside.append(TableCells.#markdown(match, html, gone, draw));
                    at = match.index + match[0].length;
                } else {
                    inside.append(cell.slice(at, to));
                    at = to;
                }
            }
        };
        draw(0, cell.length, into);
    }

    static #next(cell: string, from: number, to: number): RegExpExecArray | null {
        const pattern = new RegExp(TableCells.INLINE);
        pattern.lastIndex = from;
        const match = pattern.exec(cell);
        return match && match.index + match[0].length <= to ? match : null;
    }

    static #markdown(
        match: RegExpExecArray,
        html: HtmlInline[],
        gone: ((raw: string) => boolean) | undefined,
        draw: (from: number, to: number, into: HTMLElement) => void,
    ): HTMLElement {
        const piece = TableCells.#piece(match);
        const [text, code, , , , wiki] = match;
        // Where a link starts in the text of the cell, for a click on it.
        if (piece.className === "cm-link") {
            piece.dataset.at = String(match.index);
            const raw = text.replace(/^!/, "").replaceAll("\\|", "|");
            if (gone?.(raw)) piece.classList.add("cm-link-missing");
        }
        // The words between the marks can hold HTML.
        const start = match.index + text.indexOf(piece.textContent ?? "");
        const end = start + (piece.textContent ?? "").length;
        if (!code && !wiki && html.some(({ from, to }) => from >= start && to <= end)) {
            piece.replaceChildren();
            draw(start, end, piece);
        }
        return piece;
    }

    static #element(
        element: HtmlInline,
        cell: string,
        gone?: (raw: string) => boolean,
        owner?: HtmlDrawingOwner,
    ): HTMLElement | Text {
        const { tag } = element;
        if (tag.name === "br") return document.createElement("br");
        if (tag.name === "img") {
            if (owner) return HtmlDrawing.image(tag, owner);
            return document.createTextNode(tag.attributes.get("alt") ?? "");
        }
        const made = document.createElement("span");
        made.className = element.look;
        if (tag.name !== "a") return made;
        const label = HtmlLink.label(cell.slice(element.textFrom, element.textTo));
        const link = HtmlLink.of(tag.attributes.get("href") ?? "", label);
        if (!link) return made;
        made.className = "cm-link";
        made.dataset.at = String(element.from);
        if (!link.web && gone?.(link.raw)) made.classList.add("cm-link-missing");
        return made;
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
