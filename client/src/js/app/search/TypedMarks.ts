import type { TextPart } from "../../../components/look/groups/TextPart";
import { HitText } from "../../../components/search/HitText";

/**
 * The pieces of a title or a folder, with the typed words marked. It is for drawing only: what
 * matches and in what order is the answer of the search.
 */
export class TypedMarks {
    static parts(text: string, query: string): TextPart[] {
        const drawn = TypedMarks.plain(text);
        const ranges: [number, number][] = [];
        for (const match of query.matchAll(/"([^"]*)"|(\S+)/g)) {
            const word = TypedMarks.plain(match[1] ?? match[2]);
            if (!word.trim()) continue;
            for (let at = drawn.indexOf(word); at >= 0; at = drawn.indexOf(word, at + 1)) {
                ranges.push([at, at + word.length]);
            }
        }
        ranges.sort((a, b) => a[0] - b[0]);
        const joined: [number, number][] = [];
        for (const [from, to] of ranges) {
            const last = joined[joined.length - 1];
            if (last && from <= last[1]) last[1] = Math.max(last[1], to);
            else joined.push([from, to]);
        }
        return HitText.parts(text, joined);
    }

    // Lower case with no accents, one code unit for one, so that the places stay true.
    private static plain(text: string): string {
        return text
            .split("")
            .map((unit) => unit.normalize("NFD")[0].toLowerCase()[0])
            .join("");
    }
}
