/** The first words of a note, without the signs of Markdown, for a card. */
export class NoteExcerpt {
    static of(text: string): string {
        const body = text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
        for (const paragraph of body.split(/\r?\n\s*\r?\n/)) {
            const line = paragraph.trim();
            // A heading, a picture, a table or a block of code says little on its own.
            if (!line || /^(#|!\[|\||```|---)/.test(line)) continue;
            return NoteExcerpt.plain(line);
        }
        return "";
    }

    private static plain(text: string): string {
        return text
            .replace(/^\s*(?:>\s*(?:\[![^\]]*\])?|[-*+]\s+(?:\[[ xX]\]\s+)?)/gm, "")
            .replace(/!?\[\[[^\]|]*\|([^\]]*)\]\]/g, "$1")
            .replace(/!?\[\[(?:[^\]|]*\/)?([^\]|]*)\]\]/g, "$1")
            .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
            .replace(/(\*\*|__|~~|==|\*|`)(.+?)\1/g, "$2")
            .replace(/\s+/g, " ")
            .trim();
    }
}
