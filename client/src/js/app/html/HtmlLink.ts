/** Where a link of HTML goes. An address that is not safe to open gives none. */
export class HtmlLink {
    private static readonly SCHEME = /^([^/?#]*?):/;
    private static readonly OPENED = /^(https?|mailto|folium)$/i;
    private static readonly WEB_PICTURE = /^https?:\/\//i;

    private constructor(
        // A web address, or a whole Markdown link for a file, as Rust reads it.
        readonly raw: string,
        readonly label: string,
        readonly web: boolean,
    ) {}

    static of(href: string, label: string): HtmlLink | null {
        const address = HtmlLink.#clean(href);
        const scheme = HtmlLink.SCHEME.exec(address)?.[1];
        if (scheme !== undefined) {
            return HtmlLink.OPENED.test(scheme) ? new HtmlLink(address, label, true) : null;
        }
        const raw = HtmlLink.#file(address, label);
        return raw === null ? null : new HtmlLink(raw, label, false);
    }

    /** What the picture at this address is asked for with. Null when it is never asked for. */
    static picture(src: string, alt: string): string | null {
        const address = HtmlLink.#clean(src);
        if (HtmlLink.WEB_PICTURE.test(address)) return address;
        return HtmlLink.SCHEME.test(address) ? null : HtmlLink.#file(address, alt);
    }

    // A browser leaves these characters out too, so that they cannot hide a scheme.
    static #clean(address: string): string {
        // eslint-disable-next-line no-control-regex
        return address.replace(/[\u0000-\u001f\u007f]/g, "").trim();
    }

    // Two slashes at the start name another computer.
    static #file(address: string, label: string): string | null {
        if (address === "" || address.startsWith("#") || /^[/\\]{2}/.test(address)) return null;
        const words = label.replace(/[[\]\\\s]+/g, " ");
        return `[${words}](<${address.replaceAll("<", "%3C").replaceAll(">", "%3E")}>)`;
    }
}
