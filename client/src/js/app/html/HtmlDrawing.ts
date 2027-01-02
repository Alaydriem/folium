import { ImageBox } from "../editor/ImageBox";
import type { HtmlDrawingOwner } from "./HtmlDrawingOwner";
import { HtmlLink } from "./HtmlLink";
import { HtmlTag } from "./HtmlTag";
import { HtmlTags } from "./HtmlTags";

// An element that is open. What is in it goes into `into`.
interface OpenElement {
    name: string;
    into: HTMLElement;
}

/**
 * Draws HTML of a note. The HTML can be from anyone, so nothing of it goes into the page: its tags
 * are read here, and new elements are made from a fixed list. No parser of the browser reads it,
 * because that one takes each word in angle brackets for a tag.
 */
export class HtmlDrawing {
    private static readonly DEEPEST = 100;
    private static readonly MOST_SPAN = 100;
    private static readonly HEADING = /^h[1-6]$/;

    readonly #root = document.createElement("div");
    readonly #open: OpenElement[] = [];

    private constructor(
        private readonly html: string,
        private readonly owner: HtmlDrawingOwner,
    ) {
        this.#root.className = "cm-html";
    }

    /**
     * Null when an element is not closed or is too deep in others, or when there is nothing to
     * show.
     */
    static draw(html: string, owner: HtmlDrawingOwner): HTMLElement | null {
        const drawing = new HtmlDrawing(html, owner);
        const root = drawing.#root;
        if (!drawing.#read()) return null;
        return root.textContent?.trim() || root.querySelector("img, hr") ? root : null;
    }

    /** Whether `draw` gives a drawing. It asks for no picture. */
    static shows(html: string): boolean {
        const nobody: HtmlDrawingOwner = {
            picture: () => new Promise(() => {}),
            missing: () => false,
            follow: () => {},
            resized: () => {},
        };
        return HtmlDrawing.draw(html, nobody) !== null;
    }

    /** A width or a height, as a style. Empty for one that is not used. */
    static size(value: string | undefined): string {
        const [, number, unit] = /^\s*(\d{1,4})(px|%)?\s*$/i.exec(value ?? "") ?? [];
        const size = Number(number);
        if (!size || (unit === "%" && size > 100)) return "";
        return `${size}${unit === "%" ? "%" : "px"}`;
    }

    /** A picture, or only its words when its address is never asked for. */
    static image({ attributes }: HtmlTag, owner: HtmlDrawingOwner): HTMLElement | Text {
        const alt = attributes.get("alt") ?? "";
        const src = attributes.get("src") ?? "";
        const target = HtmlLink.picture(src, alt);
        if (!target) return document.createTextNode(alt);
        const box = new ImageBox(
            () => owner.picture(target),
            alt,
            src,
            () => owner.resized(),
            {
                title: attributes.get("title") ?? "",
                width: HtmlDrawing.size(attributes.get("width")),
                // A share of the height of a note means nothing.
                height: HtmlDrawing.size(attributes.get("height")).replace(/^.*%$/, ""),
            },
        ).element();
        const side = attributes.get("align")?.trim().toLowerCase();
        if (side === "left" || side === "right") box.classList.add(`cm-html-float-${side}`);
        return box;
    }

    get #into(): HTMLElement {
        return this.#open.at(-1)?.into ?? this.#root;
    }

    // False for HTML that stays text.
    #read(): boolean {
        const { html } = this;
        // Where the words start that are not in the drawing yet.
        let words = 0;
        for (let at = html.indexOf("<"); at >= 0; at = html.indexOf("<", at)) {
            const past = HtmlTag.pastHidden(html, at);
            if (past < 0) return false;
            const tag = past > at ? null : HtmlTag.at(html, at);
            const to = tag?.to ?? past;
            if (to === at) {
                // Words in angle brackets, or a sign of a sum.
                at += 1;
                continue;
            }
            this.#words(words, at);
            if (tag && !this.#tag(tag)) return false;
            words = at = to;
        }
        this.#words(words, html.length);
        return this.#open.length === 0;
    }

    #words(from: number, to: number): void {
        let text = this.html.slice(from, to);
        const into = this.#into;
        // The line end after the tag is no part of the text.
        if (into.localName === "pre" && !into.hasChildNodes()) text = text.replace(/^\r?\n/, "");
        if (text) into.append(HtmlTag.decoded(text));
    }

    #tag(tag: HtmlTag): boolean {
        const { name } = tag;
        if (name === "img") {
            if (!tag.closes) this.#into.append(HtmlDrawing.image(tag, this.owner));
        } else if (HtmlTags.ALONE.has(name)) {
            if (!tag.closes) this.#into.append(document.createElement(name));
        } else if (tag.closes) {
            return this.#open.pop()?.name === name;
        } else {
            const into = this.#made(tag);
            if (into !== this.#into) this.#into.append(into);
            this.#open.push({ name, into });
        }
        return this.#open.length <= HtmlDrawing.DEEPEST;
    }

    // The element for a tag. One that is not drawn itself puts what is in it into the one around.
    #made(tag: HtmlTag): HTMLElement {
        const { name, attributes } = tag;
        const inside = (wanted: string) => this.#open.some((open) => open.name === wanted);
        if (name === "picture") return this.#into;
        if (name === "a") return inside("a") ? this.#into : this.#link(tag);
        const made = document.createElement(name === "center" ? "div" : name);
        const title = attributes.get("title");
        if (title) made.title = title;
        if (HtmlDrawing.HEADING.test(name)) made.classList.add("cm-h", `cm-${name}`);
        if (name === "code" && !inside("pre")) made.classList.add("cm-inline-code");
        if (name === "center") made.classList.add("cm-html-center");
        else if (HtmlTags.BLOCK.has(name)) this.#align(tag, made);
        if (name === "table" || name === "td" || name === "th") {
            made.style.width = HtmlDrawing.size(attributes.get("width"));
        }
        if (name === "td" || name === "th") this.#span(tag, made);
        if (name === "details") {
            if (attributes.has("open")) made.setAttribute("open", "");
            made.addEventListener("toggle", () => this.owner.resized());
        }
        return made;
    }

    #align({ attributes }: HtmlTag, made: HTMLElement): void {
        const side = attributes.get("align")?.trim().toLowerCase();
        if (side === "left" || side === "center" || side === "right") {
            made.classList.add(`cm-html-${side}`);
        }
    }

    #span({ attributes }: HtmlTag, made: HTMLElement): void {
        for (const name of ["colspan", "rowspan"]) {
            const value = attributes.get(name) ?? "";
            const cells = /^\d{1,3}$/.test(value) ? Number(value) : 0;
            if (cells > 1 && cells <= HtmlDrawing.MOST_SPAN) made.setAttribute(name, String(cells));
        }
    }

    // The page never gets the address, so only Folium can follow the link.
    #link({ to, attributes }: HtmlTag): HTMLElement {
        const label = HtmlLink.label(this.html.slice(to, this.#endOfLink(to)));
        const link = HtmlLink.of(attributes.get("href") ?? "", label);
        if (!link) return this.#into;
        const made = document.createElement("span");
        made.className = "cm-link";
        made.setAttribute("role", "link");
        const title = attributes.get("title");
        if (title) made.title = title;
        if (!link.web && this.owner.missing(link.raw)) made.classList.add("cm-link-missing");
        made.addEventListener("mousedown", (event) => {
            if (event.button !== 0 || event.shiftKey) return;
            event.preventDefault();
            event.stopPropagation();
            this.owner.follow(link, event);
        });
        // A link in the head of a part that opens must not open it too.
        made.addEventListener("click", (event) => event.preventDefault());
        return made;
    }

    #endOfLink(from: number): number {
        const length = this.html.slice(from, from + HtmlLink.LONGEST_LABEL).search(/<\/a\s*>/i);
        return length < 0 ? from : from + length;
    }
}
