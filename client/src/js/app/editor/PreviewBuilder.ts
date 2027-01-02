import { syntaxTree } from "@codemirror/language";
import type { Range } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import type { HtmlBlocks } from "../html/HtmlBlocks";
import { HtmlInline } from "../html/HtmlInline";
import { HtmlInlineWidget } from "../html/HtmlInlineWidget";
import { HtmlLink } from "../html/HtmlLink";
import { BulletWidget } from "./BulletWidget";
import { CheckboxWidget } from "./CheckboxWidget";
import { CodeTools } from "./CodeTools";
import { EmbedLine } from "./EmbedLine";
import { EmbedSelection } from "./EmbedSelection";
import { HtmlCode } from "./HtmlCode";
import { ImageWidget } from "./ImageWidget";
import type { LinkCache } from "./LinkCache";
import type { MediaSource } from "./MediaSource";
import { TableBlock } from "./TableBlock";
import type { TableBlocks } from "./TableBlocks";
import { TableRowWidget } from "./TableRowWidget";
import { TextWidget } from "./TextWidget";

/**
 * The decorations of the visible lines. They only change how the text looks. The marks of bold,
 * italic, strikethrough, inline code and headings are hidden all the time; other marks show where
 * the cursor is.
 */
export class PreviewBuilder {
    private static readonly HIDE = Decoration.replace({});
    private static readonly LINKS = new Set(["Link", "Image", "Autolink", "URL"]);
    // Code is not words, so it gets no red lines.
    private static readonly UNCHECKED = { spellcheck: "false" };
    // The mark at the head of a callout, with a title after it.
    private static readonly CALLOUT = /^(\s*>\s*)(\[!\w+\][+-]?[ \t]+)(?=\S)/;

    private static readonly HEADING_LINE = /^#{1,6}[ \t]/;
    private static readonly TASK_LINE = /^\s*[-*+][ \t]+\[[ xX]\]/;

    #found: Range<Decoration>[] = [];
    #hidden: Range<Decoration>[] = [];
    // Ranges of code and addresses, where text is only text.
    #plain: [number, number][] = [];

    constructor(
        private readonly view: EditorView,
        private readonly links: LinkCache,
        // Null for a text that is only read, as `tables` is.
        private readonly media: MediaSource | null,
        private readonly tables: TableBlocks | null,
        private readonly showMarks: boolean,
        // Given for a text that is only read. A range that it names shows as it is written, and
        // pictures, pages and tables stay text.
        private readonly written: ((from: number, to: number) => boolean) | null = null,
        private readonly html: HtmlBlocks | null = null,
    ) {}

    build(): { all: DecorationSet; atomic: DecorationSet } {
        for (const { from, to } of this.view.visibleRanges) {
            this.#tree(from, to);
            this.#text(from, to);
        }
        return {
            all: Decoration.set(this.#found, true),
            atomic: Decoration.set(this.#hidden, true),
        };
    }

    // True when the cursor or selection is at the range, so that its marks show.
    #at(from: number, to: number): boolean {
        if (!this.view.hasFocus) return false;
        return this.view.state.selection.ranges.some(
            (range) => range.from <= to && range.to >= from,
        );
    }

    // A selected picture or page keeps its text out of sight.
    #chosen(from: number): boolean {
        return EmbedSelection.at(this.view.state)?.from === from;
    }

    #onLine(position: number): boolean {
        const line = this.view.state.doc.lineAt(position);
        return this.#at(line.from, line.to);
    }

    #hide(from: number, to: number): void {
        if (from < to && !this.written?.(from, to)) {
            this.#found.push(PreviewBuilder.HIDE.range(from, to));
        }
    }

    // The line of an embed takes almost no room while the embed under it stands for it.
    #hideSource(from: number, to: number): void {
        this.#hide(from, to);
        const line = this.view.state.doc.lineAt(from);
        this.#found.push(Decoration.line({ class: "cm-embed-source" }).range(line.from));
    }

    #mark(name: string, from: number, to: number, attributes?: Record<string, string>): void {
        if (from < to) {
            this.#found.push(Decoration.mark({ class: name, attributes }).range(from, to));
        }
    }

    #replace(from: number, to: number, widget: TextWidget | BulletWidget | CheckboxWidget): void {
        if (!this.written?.(from, to)) {
            this.#found.push(Decoration.replace({ widget }).range(from, to));
        }
    }

    #lines(
        from: number,
        to: number,
        name: (first: boolean, last: boolean) => string,
        attributes?: Record<string, string>,
    ): void {
        const { doc } = this.view.state;
        const first = doc.lineAt(from).number;
        const last = doc.lineAt(to).number;
        const visible = this.view.viewport;
        const start = Math.max(first, doc.lineAt(visible.from).number);
        const end = Math.min(last, doc.lineAt(visible.to).number);
        for (let number = start; number <= end; number += 1) {
            const line = Decoration.line({
                class: name(number === first, number === last),
                attributes,
            });
            this.#found.push(line.range(doc.line(number).from));
        }
    }

    // A mark that stays hidden: the cursor steps over it.
    #secret(from: number, to: number, parent: SyntaxNode): void {
        if (this.showMarks && this.#at(parent.from, parent.to)) {
            this.#mark("cm-mark", from, to);
            return;
        }
        this.#hide(from, to);
        if (from < to) this.#hidden.push(PreviewBuilder.HIDE.range(from, to));
    }

    // A mark that shows when the cursor is in its element.
    #soft(from: number, to: number, start: number, end: number): void {
        if (this.#at(start, end)) this.#mark("cm-mark", from, to);
        else this.#hide(from, to);
    }

    #tree(from: number, to: number): void {
        const { state } = this.view;
        syntaxTree(state).iterate({
            from,
            to,
            enter: (ref) => {
                const node = ref.node;
                const parent = node.parent;
                const name = ref.name;
                if (name.startsWith("ATXHeading")) {
                    this.#lines(ref.from, ref.to, () => `cm-h cm-h${name.slice(10)}`);
                } else if (name === "HeaderMark" && parent?.name.startsWith("ATXHeading")) {
                    const spaced = state.sliceDoc(ref.to, ref.to + 1) === " ";
                    this.#secret(ref.from, spaced ? ref.to + 1 : ref.to, parent);
                } else if ((name === "EmphasisMark" || name === "StrikethroughMark") && parent) {
                    this.#secret(ref.from, ref.to, parent);
                } else if (name === "CodeMark" && parent?.name === "InlineCode") {
                    this.#secret(ref.from, ref.to, parent);
                } else if (name === "InlineCode") {
                    this.#mark("cm-inline-code", ref.from, ref.to, PreviewBuilder.UNCHECKED);
                    this.#plain.push([ref.from, ref.to]);
                } else if (
                    PreviewBuilder.LINKS.has(name) &&
                    HtmlCode.holds(state, syntaxTree(state), ref.from)
                ) {
                    this.#plain.push([ref.from, ref.to]);
                } else if (name === "Link") {
                    this.#link(node);
                } else if (name === "Image") {
                    this.#image(node);
                    return false;
                } else if (name === "URL" && parent?.name !== "Link") {
                    this.#mark("cm-link", ref.from, ref.to);
                    this.#plain.push([ref.from, ref.to]);
                } else if (name === "Autolink") {
                    this.#plain.push([ref.from, ref.to]);
                } else if (name === "ListMark") {
                    this.#listMark(node);
                } else if (name === "TaskMarker") {
                    const checked = state.sliceDoc(ref.from + 1, ref.from + 2) !== " ";
                    const done = checked ? " cm-task-done" : "";
                    this.#lines(ref.from, ref.from, () => `cm-task-line${done}`);
                    if (checked && parent) this.#words(ref.to, parent.to);
                    this.#task(ref.from, ref.to, checked);
                } else if (name === "Blockquote") {
                    this.#quote(ref.from, ref.to);
                } else if (name === "QuoteMark") {
                    if (!this.#onLine(ref.from)) {
                        const spaced = state.sliceDoc(ref.to, ref.to + 1) === " ";
                        this.#hide(ref.from, spaced ? ref.to + 1 : ref.to);
                    }
                } else if (name === "FencedCode" || name === "CodeBlock") {
                    this.#code(node);
                    this.#plain.push([ref.from, ref.to]);
                } else if (name === "HorizontalRule") {
                    if (!this.#onLine(ref.from)) {
                        this.#replace(ref.from, ref.to, new TextWidget("", "cm-rule"));
                    }
                } else if (name === "HTMLBlock") {
                    if (this.html?.isText(state, ref.from) ?? true) {
                        this.#lines(ref.from, ref.to, () => "cm-html-source");
                        this.#looseTags(ref.from, ref.to);
                    }
                    this.#plain.push([ref.from, ref.to]);
                    return false;
                } else if (name === "Entity") {
                    this.#entity(ref.from, ref.to);
                } else if (name === "Table") {
                    // A table directly under the note is a block of its own.
                    if (this.written) this.#lines(ref.from, ref.to, () => "cm-table-source");
                    else if (parent?.name !== "Document") this.#table(ref.from, ref.to);
                    else if (this.tables?.isText(state, ref.from)) {
                        this.#lines(ref.from, ref.to, () => "cm-table-source");
                    }
                    this.#plain.push([ref.from, ref.to]);
                    return false;
                }
                return true;
            },
        });
    }

    // The words of a task, without the space around them.
    #words(from: number, to: number): void {
        const text = this.view.state.sliceDoc(from, to);
        const start = from + text.length - text.trimStart().length;
        this.#mark("cm-task-words", start, from + text.trimEnd().length);
    }

    #quote(from: number, to: number): void {
        this.#lines(from, to, (first, last) => {
            return `cm-quote${first ? " cm-quote-first" : ""}${last ? " cm-quote-last" : ""}`;
        });
        const line = this.view.state.doc.lineAt(from);
        const head = PreviewBuilder.CALLOUT.exec(line.text);
        if (!head) return;
        this.#lines(from, from, () => "cm-callout-head");
        const mark = line.from + head[1].length;
        if (!this.#onLine(from)) this.#hide(mark, mark + head[2].length);
    }

    #link(node: SyntaxNode): void {
        const marks = node.getChildren("LinkMark");
        const address = node.getChild("URL");
        // `[[target]]` also parses as a link; it is read from the text.
        if (marks.length < 2 || !address) return;
        this.#plain.push([address.from, address.to]);
        // It is text to edit, so it takes a press as any other text does.
        if (this.links.isGone(this.view.state.sliceDoc(node.from, node.to))) {
            this.#mark("cm-link-missing", node.from, node.to);
            return;
        }
        this.#mark("cm-link", marks[0].to, marks[1].from);
        this.#soft(marks[0].from, marks[0].to, node.from, node.to);
        this.#soft(marks[1].from, node.to, node.from, node.to);
    }

    #image(node: SyntaxNode): void {
        const { media } = this;
        if (!media || this.written) return;
        const { state } = this.view;
        const line = state.doc.lineAt(node.from);
        const text = state.sliceDoc(node.from, node.to);
        const embed = EmbedLine.parse(text);
        if (!embed || node.to > line.to || this.links.isGone(embed.target)) return;
        if (this.#at(node.from, node.to) && !this.#chosen(node.from)) return;
        // Alone on its line, the image is under it; in running text it takes the place of the mark.
        if (line.text.trim() === text) {
            this.#hideSource(node.from, node.to);
        } else if (embed.kind === "image") {
            const widget = new ImageWidget(media, embed.target, embed.alt, false);
            this.#found.push(Decoration.replace({ widget }).range(node.from, node.to));
        }
    }

    // True where the marks of a list line are read as text.
    #raw(from: number, to: number): boolean {
        return this.showMarks && this.#at(from, to);
    }

    // The box stands for its mark also with the cursor on the line, so that no text moves.
    #task(from: number, to: number, checked: boolean): void {
        if (this.#raw(from, to)) return;
        const end = this.view.state.sliceDoc(to, to + 1) === " " ? to + 1 : to;
        this.#replace(from, end, new CheckboxWidget(checked));
        this.#hidden.push(PreviewBuilder.HIDE.range(from, end));
    }

    #listMark(node: SyntaxNode): void {
        const { state } = this.view;
        const item = node.parent;
        const bulleted = item?.parent?.name === "BulletList";
        if (!bulleted && item?.parent?.name !== "OrderedList") return;
        const line = state.doc.lineAt(node.from);
        const lead = state.sliceDoc(line.from, node.from);
        const spaced = state.sliceDoc(node.to, node.to + 1) === " ";
        const end = spaced ? node.to + 1 : node.to;
        const task = bulleted && !!item!.getChild("Task");
        // A mark inside a quote keeps the layout of the quote.
        if (spaced && lead.trim() === "") {
            this.#hanging(line.from, lead, task ? "task" : bulleted ? "bullet" : "number");
        }
        if (!bulleted) {
            if (spaced) this.#mark("cm-number", node.from, end);
            return;
        }
        // A mark with no space after it may still become something else.
        if (spaced ? this.#raw(node.from, node.to) : this.#at(node.from, node.to)) return;
        if (task) this.#hide(node.from, end);
        else this.#replace(node.from, end, new BulletWidget());
        if (spaced) this.#hidden.push(PreviewBuilder.HIDE.range(node.from, end));
    }

    // The wrapped lines of a list item start under its first word.
    #hanging(start: number, lead: string, kind: "task" | "bullet" | "number"): void {
        const depth = lead.replaceAll("\t", "    ").length;
        const style = `--list-indent: calc(${depth} * var(--size-8))`;
        const line = { class: `cm-list-line cm-list-${kind}`, attributes: { style } };
        this.#found.push(Decoration.line(line).range(start));
        this.#mark("cm-list-indent", start, start + lead.length);
    }

    #code(node: SyntaxNode): void {
        const fenced = node.name === "FencedCode";
        // The line of the closing marks is the edge below the code.
        const open = fenced && node.getChildren("CodeMark").length < 2;
        this.#lines(
            node.from,
            node.to,
            (first, last) => {
                // Only a block with marks has the row, and so the room for it.
                const head = fenced
                    ? " cm-codeblock-first cm-codeblock-fenced"
                    : " cm-codeblock-first";
                const tail =
                    open && !first ? " cm-codeblock-last cm-codeblock-open" : " cm-codeblock-last";
                return `cm-codeblock${first ? head : ""}${last ? tail : ""}`;
            },
            PreviewBuilder.UNCHECKED,
        );
        if (!fenced) return;
        const { doc } = this.view.state;
        const info = node.getChild("CodeInfo");
        if (info) this.#mark("cm-code-language", info.from, info.to);
        for (const mark of node.getChildren("CodeMark")) {
            if (this.#onLine(mark.from)) continue;
            const line = doc.lineAt(mark.from);
            // The language stays in sight on the first line.
            const named = info && info.from > mark.from && info.from <= line.to;
            this.#hide(mark.from, named ? info.from : line.to);
            // With nothing to show, the line is only the edge of the block.
            const whole = line.from <= node.from && node.to <= line.to;
            if (!named && !whole && doc.sliceString(line.from, mark.from).trim() === "") {
                this.#lines(mark.from, mark.from, () => "cm-codeblock-edge");
            }
        }
        if (!this.written) this.#tools(node);
    }

    #tools(node: SyntaxNode): void {
        const { state } = this.view;
        const widget = new CodeTools(this.#at(node.from, node.to), !state.readOnly);
        const end = state.doc.lineAt(node.from).to;
        this.#found.push(Decoration.widget({ widget, side: 1 }).range(end));
    }

    #entity(from: number, to: number): void {
        if (this.#at(from, to)) return;
        // Only the entity itself is given to the parser, which never runs what it reads.
        const source = this.view.state.sliceDoc(from, to);
        const read = new DOMParser().parseFromString(source, "text/html").body.textContent;
        if (read && read !== source) this.#replace(from, to, new TextWidget(read, "cm-entity"));
    }

    #table(from: number, to: number): void {
        const { doc } = this.view.state;
        if (this.#at(from, to)) {
            this.#lines(from, to, () => "cm-table-source");
            return;
        }
        const first = doc.lineAt(from).number;
        const last = doc.lineAt(to).number;
        for (let number = first; number <= last; number += 1) {
            const line = doc.line(number);
            if (line.from > this.view.viewport.to || line.to < this.view.viewport.from) continue;
            const divider = number === first + 1;
            const widget = divider
                ? new TextWidget("", "cm-table-divider")
                : new TableRowWidget(
                      line.text,
                      number === first,
                      (raw) => this.links.isGone(raw),
                      this.links.flips,
                  );
            this.#found.push(Decoration.replace({ widget }).range(line.from, line.to));
            let name = divider ? "cm-table-divider-line" : "cm-table-line";
            if (number === first) name += " cm-table-first";
            if (number === last) name += " cm-table-last";
            // Every second row under the head has its own ground.
            if (number > first + 1 && (number - first) % 2 === 0) name += " cm-table-odd";
            this.#found.push(Decoration.line({ class: name }).range(line.from));
        }
    }

    // What the Markdown parser does not know: `[[links]]`, stage directions and blank lines.
    #text(from: number, to: number): void {
        const { doc } = this.view.state;
        for (let at = from; at <= to;) {
            const line = doc.lineAt(at);
            if (line.length === 0) {
                const name = this.#heads(line.number) ? "cm-blank cm-blank-tasks" : "cm-blank";
                this.#found.push(Decoration.line({ class: name }).range(line.from));
            }
            if (line.text.includes("[[")) this.#wikiLinks(line.from, line.text);
            // A link that is being typed shows as one.
            const typed = /\[\[[^\[\]\n]*$/.exec(line.text);
            if (typed && !this.#isPlain(line.from + typed.index))
                this.#mark("cm-typed-link", line.from + typed.index, line.to);
            if (line.text.includes("<") && !TableBlock.WIDTHS.test(line.text)) {
                this.#stage(line.from, line.text, this.#elements(line.from, line.text));
            }
            at = line.to + 1;
        }
    }

    // True for the empty line between a heading and its first task.
    #heads(number: number): boolean {
        const { doc } = this.view.state;
        if (number === 1 || number === doc.lines) return false;
        return (
            PreviewBuilder.HEADING_LINE.test(doc.line(number - 1).text) &&
            PreviewBuilder.TASK_LINE.test(doc.line(number + 1).text)
        );
    }

    #isPlain(at: number): boolean {
        return this.#plain.some(([from, to]) => at >= from && at < to);
    }

    // The tags of a block that cannot be drawn are muted, as all words in angle brackets are. In a
    // block that a person opened they keep their colors.
    #looseTags(from: number, to: number): void {
        const { doc } = this.view.state;
        if (!this.html || this.html.textShown(this.view.state) === doc.lineAt(from).from) return;
        const visible = this.view.viewport;
        const start = Math.max(from, doc.lineAt(visible.from).from);
        const end = Math.min(to, doc.lineAt(visible.to).to);
        if (start >= end) return;
        for (const match of doc.sliceString(start, end).matchAll(/<[^<>\n]+>/g)) {
            const at = start + match.index;
            this.#mark("cm-stage", at, at + match[0].length);
        }
    }

    // Draws the HTML of a line, and gives what it drew.
    #elements(start: number, text: string): HtmlInline[] {
        const { html } = this;
        if (!html || this.written) return [];
        const found = HtmlInline.find(text, (at) => this.#isPlain(start + at));
        for (const element of found) {
            const [from, to] = [start + element.from, start + element.to];
            const [textFrom, textTo] = [start + element.textFrom, start + element.textTo];
            const { tag } = element;
            if (tag.name === "br" || tag.name === "img") {
                if (this.#at(from, to)) {
                    this.#mark("cm-mark", from, to);
                    continue;
                }
                const source = text.slice(element.from, element.to);
                const widget = new HtmlInlineWidget(
                    tag,
                    source,
                    html.drawingOwner,
                    this.links.flips,
                );
                this.#found.push(Decoration.replace({ widget }).range(from, to));
                continue;
            }
            this.#soft(from, textFrom, from, to);
            this.#soft(textTo, to, from, to);
            if (tag.name === "a") this.#htmlLink(element, text, textFrom, textTo);
            else if (element.look) this.#mark(element.look, textFrom, textTo);
        }
        return found;
    }

    #htmlLink(element: HtmlInline, text: string, from: number, to: number): void {
        const label = HtmlLink.label(text.slice(element.textFrom, element.textTo));
        const link = HtmlLink.of(element.tag.attributes.get("href") ?? "", label);
        if (!link) return;
        const gone = !link.web && this.links.isGone(link.raw);
        this.#mark(gone ? "cm-link cm-link-missing" : "cm-link", from, to);
    }

    #stage(start: number, text: string, drawn: HtmlInline[]): void {
        for (const match of text.matchAll(/<[^<>\n]+>/g)) {
            const from = start + match.index;
            if (drawn.some((element) => element.marks(match.index))) continue;
            if (!this.#isPlain(from)) this.#mark("cm-stage", from, from + match[0].length);
        }
    }

    #wikiLinks(start: number, text: string): void {
        for (const match of text.matchAll(/(!?)\[\[([^\[\]\n]+)\]\]/g)) {
            const from = start + match.index;
            const to = from + match[0].length;
            if (
                this.#isPlain(from) ||
                HtmlCode.holds(this.view.state, syntaxTree(this.view.state), from)
            )
                continue;
            const alone = text.trim() === match[0];
            const embed = alone ? EmbedLine.parse(match[0]) : null;
            // A text that is only read shows an embed as it is written: no picture stands under it.
            if (this.written && (match[1] || embed)) continue;
            if (embed && !this.links.isGone(embed.target)) {
                if (this.#at(from, to) && !this.#chosen(start)) this.#mark("cm-mark", from, to);
                else this.#hideSource(from, to);
                continue;
            }
            // A picture or page that is gone is only its text.
            if (embed) continue;
            const raw = `[[${match[2]}]]`;
            if (this.links.isGone(raw)) {
                // A picture in running text is its text too; a link says that it goes nowhere.
                const picture = match[1] && EmbedLine.parse(match[0]);
                if (!picture) {
                    this.#mark("cm-link cm-link-missing", from, to, { "data-link": raw });
                }
                continue;
            }
            const inner = from + match[1].length + 2;
            const bar = match[2].indexOf("|");
            const target = bar < 0 ? match[2] : match[2].slice(0, bar);
            // What shows: the text after the bar, or else the last part of the target.
            const label = bar < 0 ? inner + target.lastIndexOf("/") + 1 : inner + bar + 1;
            const shown = this.#at(from, to);
            this.#mark("cm-link", shown ? inner : label, to - 2, { "data-link": raw });
            if (shown) {
                this.#mark("cm-mark", from, inner);
                this.#mark("cm-mark", to - 2, to);
            } else {
                this.#hide(from, label);
                this.#hide(to - 2, to);
            }
        }
    }
}
