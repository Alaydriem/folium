import { InlineRewrite } from "./InlineRewrite";
import type { InlineKind } from "./InlineKind";

/** Bold, italic, strikethrough and code for the chosen text of the field of one cell. */
export class TableCellMark {
    static toggle(field: HTMLTextAreaElement, kind: InlineKind): void {
        const mark = InlineRewrite.MARKS[kind];
        const { value } = field;
        let from = field.selectionStart;
        let to = field.selectionEnd;
        // Space at the ends stays outside the marks.
        while (from < to && /\s/.test(value[from])) from += 1;
        while (from < to && /\s/.test(value[to - 1])) to -= 1;
        // Marks that were chosen with the words count as marks around them.
        while (to - from > 1 && value[from] === mark[0] && value[to - 1] === mark[0]) {
            from += 1;
            to -= 1;
        }
        const run = (at: number, step: 1 | -1) => {
            let count = 0;
            while (value[at + count * step] === mark[0]) count += 1;
            return count;
        };
        const around = Math.min(run(from - 1, -1), run(to, 1));
        // Three stars are bold and italic; two are only bold.
        const on = kind === "italic" ? around % 2 === 1 : around >= mark.length;
        const width = mark.length;
        if (on) {
            const words = value.slice(from, to);
            field.setRangeText(words, from - width, to + width);
            field.setSelectionRange(from - width, to - width);
        } else {
            field.setRangeText(mark + value.slice(from, to) + mark, from, to);
            field.setSelectionRange(from + width, to + width);
        }
    }
}
