/** A line that holds one embed and nothing else: an image or a page. */
export class EmbedLine {
    static readonly IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;
    static readonly PAGE = /\.html?$/i;
    static readonly REMOTE = /^https?:\/\//i;

    private constructor(
        readonly kind: "image" | "page",
        // A whole link for a file of the repo, or a web address.
        readonly target: string,
        readonly alt: string,
    ) {}

    static parse(text: string): EmbedLine | null {
        const trimmed = text.trim();
        const wiki = /^!?\[\[([^\[\]|#\n]+)(?:\|([^\[\]\n]*))?\]\]$/.exec(trimmed);
        if (wiki) {
            const name = wiki[1].trim();
            const raw = `[[${name}]]`;
            if (EmbedLine.IMAGE.test(name)) return new EmbedLine("image", raw, wiki[2] ?? name);
            if (EmbedLine.PAGE.test(name)) return new EmbedLine("page", raw, wiki[2] ?? name);
            return null;
        }
        const markdown = /^!\[([^\]\n]*)\]\(\s*(<?)([^)\n>]+?)>?(?:\s+"[^"]*")?\s*\)$/.exec(
            trimmed,
        );
        if (!markdown) return null;
        const [, alt, angle, address] = markdown;
        if (EmbedLine.REMOTE.test(address)) return new EmbedLine("image", address, alt);
        const kind = EmbedLine.PAGE.test(address) ? "page" : "image";
        // A space is part of an address only between angle brackets.
        // Without the brackets in the text, what follows a space is the title.
        const written = angle && /\s/.test(address) ? `<${address}>` : address;
        return new EmbedLine(kind, `[${alt}](${written})`, alt);
    }
}
