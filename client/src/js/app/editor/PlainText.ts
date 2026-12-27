/** Markdown as a reader sees it, for the places that show a line of a note outside the editor. */
export class PlainText {
    static of(text: string): string {
        return text
            .replace(/!?\[\[([^\[\]\n]+)\]\]/g, (_, inner: string) => {
                const [target, label] = inner.split("|");
                return label ?? target.slice(target.lastIndexOf("/") + 1);
            })
            .replace(/!?\[([^\[\]\n]*)\]\([^)\n]*\)/g, "$1")
            .replace(/(\*\*|__|~~|`)(.+?)\1/g, "$2")
            .replace(/(?<![\w*])\*([^*\n]+)\*(?![\w*])/g, "$1")
            .replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, "$1");
    }
}
