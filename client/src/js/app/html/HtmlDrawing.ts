import { ImageBox } from "../editor/ImageBox";
import type { HtmlDrawingOwner } from "./HtmlDrawingOwner";
import { HtmlLink } from "./HtmlLink";
import { HtmlTag } from "./HtmlTag";
import { HtmlTags } from "./HtmlTags";

/**
 * Draws HTML of a note. The HTML can be from anyone, so nothing of it goes into the page: it is
 * read apart from the page, and new elements are made from a fixed list.
 */
export class HtmlDrawing {
    private static readonly DEEPEST = 100;
    private static readonly MOST_SPAN = 100;
    private static readonly HEADING = /^h[1-6]$/;

    // True when a part is deeper than what is drawn.
    #deep = false;

    private constructor(private readonly owner: HtmlDrawingOwner) {}

    /** Null when an element is not closed, or when there is nothing to show. */
    static draw(html: string, owner: HtmlDrawingOwner): HTMLElement | null {
        if (!HtmlTag.allClosed(html)) return null;
        // A parsed document runs no script and loads nothing.
        const { body } = new DOMParser().parseFromString(html, "text/html");
        const drawing = new HtmlDrawing(owner);
        const into = document.createElement("div");
        into.className = "cm-html";
        drawing.#children(body, into, 0);
        const empty = !into.textContent?.trim() && !into.querySelector("img, hr");
        return drawing.#deep || empty ? null : into;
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
    static size(value: string | null | undefined): string {
        const [, number, unit] = /^\s*(\d{1,4})(px|%)?\s*$/i.exec(value ?? "") ?? [];
        const size = Number(number);
        if (!size || (unit === "%" && size > 100)) return "";
        return `${size}${unit === "%" ? "%" : "px"}`;
    }

    /** A picture, or only its words when its address is never asked for. */
    static image(
        attribute: (name: string) => string | null | undefined,
        owner: HtmlDrawingOwner,
    ): HTMLElement | Text {
        const alt = attribute("alt") ?? "";
        const src = attribute("src") ?? "";
        const target = HtmlLink.picture(src, alt);
        if (!target) return document.createTextNode(alt);
        const box = new ImageBox(
            () => owner.picture(target),
            alt,
            src,
            () => owner.resized(),
            {
                title: attribute("title") ?? "",
                width: HtmlDrawing.size(attribute("width")),
                // A share of the height of a note means nothing.
                height: HtmlDrawing.size(attribute("height")).replace(/^.*%$/, ""),
            },
        ).element();
        const side = attribute("align")?.trim().toLowerCase();
        if (side === "left" || side === "right") box.classList.add(`cm-html-float-${side}`);
        return box;
    }

    #children(from: Node, into: HTMLElement, depth: number): void {
        if (depth > HtmlDrawing.DEEPEST) {
            this.#deep = true;
            return;
        }
        for (const node of from.childNodes) {
            if (node.nodeType === Node.TEXT_NODE) into.append(node.textContent ?? "");
            else if (node.nodeType === Node.ELEMENT_NODE)
                this.#element(node as Element, into, depth);
        }
    }

    #element(read: Element, into: HTMLElement, depth: number): void {
        const name = read.localName.toLowerCase();
        if (HtmlTags.DROPPED.has(name)) return;
        if (name === "img") {
            into.append(HtmlDrawing.image((key) => read.getAttribute(key), this.owner));
            return;
        }
        const made = this.#made(read, name);
        // Of an element that is not drawn, what is in it stays.
        this.#children(read, made ?? into, depth + 1);
        if (made) into.append(made);
    }

    #made(read: Element, name: string): HTMLElement | null {
        if (name === "a") return this.#link(read);
        if (!HtmlTags.knows(name) || name === "picture") return null;
        const made = document.createElement(name === "center" ? "div" : name);
        const title = read.getAttribute("title");
        if (title) made.title = title;
        if (HtmlDrawing.HEADING.test(name)) made.classList.add("cm-h", `cm-${name}`);
        if (name === "code" && !read.closest("pre")) made.classList.add("cm-inline-code");
        if (name === "center") made.classList.add("cm-html-center");
        else if (HtmlTags.BLOCK.has(name)) this.#align(read, made);
        if (name === "table" || name === "td" || name === "th") {
            made.style.width = HtmlDrawing.size(read.getAttribute("width"));
        }
        if (name === "td" || name === "th") this.#span(read, made);
        if (name === "details") {
            if (read.hasAttribute("open")) made.setAttribute("open", "");
            made.addEventListener("toggle", () => this.owner.resized());
        }
        return made;
    }

    #align(read: Element, made: HTMLElement): void {
        const side = read.getAttribute("align")?.trim().toLowerCase();
        if (side === "left" || side === "center" || side === "right") {
            made.classList.add(`cm-html-${side}`);
        }
    }

    #span(read: Element, made: HTMLElement): void {
        for (const name of ["colspan", "rowspan"]) {
            const value = read.getAttribute(name) ?? "";
            const cells = /^\d{1,3}$/.test(value) ? Number(value) : 0;
            if (cells > 1 && cells <= HtmlDrawing.MOST_SPAN) made.setAttribute(name, String(cells));
        }
    }

    // The page never gets the address, so only Folium can follow the link.
    #link(read: Element): HTMLElement | null {
        const label = (read.textContent ?? "").replace(/\s+/g, " ").trim();
        const link = HtmlLink.of(read.getAttribute("href") ?? "", label);
        if (!link) return null;
        const made = document.createElement("span");
        made.className = "cm-link";
        made.setAttribute("role", "link");
        const title = read.getAttribute("title");
        if (title) made.title = title;
        if (!link.web && this.owner.missing(link.raw)) made.classList.add("cm-link-missing");
        made.addEventListener("mousedown", (event) => {
            if (event.button !== 0 || event.shiftKey) return;
            event.preventDefault();
            event.stopPropagation();
            this.owner.follow(link, event);
        });
        return made;
    }
}
