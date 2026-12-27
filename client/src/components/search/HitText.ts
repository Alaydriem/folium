export class HitText {
    // Ranges are UTF-16 offsets, in order, which is how a JavaScript string counts.
    static parts(excerpt: string, ranges: [number, number][]): { text: string; found: boolean }[] {
        const parts: { text: string; found: boolean }[] = [];
        let end = 0;
        for (const [from, to] of ranges) {
            parts.push({ text: excerpt.slice(end, from), found: false });
            parts.push({ text: excerpt.slice(from, to), found: true });
            end = to;
        }
        parts.push({ text: excerpt.slice(end), found: false });
        return parts.filter((part) => part.text !== "");
    }

    static folders(path: string): string[] {
        return path.split("/").slice(0, -1);
    }
}
