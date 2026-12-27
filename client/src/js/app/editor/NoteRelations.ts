import type { Link, NoteLinks } from "../../bindings";
import { SentenceText } from "../graph/SentenceText";
import type { NoteBacklink } from "./NoteBacklink";
import { PlainText } from "./PlainText";

/** What the links of a note say about the notes around it. */
export class NoteRelations {
    private static readonly NOTE = /\.md$/i;

    // One sentence for each note: the first one that links here.
    static backlinks(links: NoteLinks, path: string): NoteBacklink[] {
        const found = new Map<string, NoteBacklink>();
        for (const link of links.incoming) {
            if (link.from_path === path || found.has(link.from_path)) continue;
            found.set(link.from_path, NoteRelations.#sentence(link));
        }
        return [...found.values()];
    }

    static linkedNotes(links: NoteLinks, path: string): number {
        const notes = new Set<string>();
        for (const link of links.incoming) notes.add(link.from_path);
        for (const link of links.outgoing) {
            if (link.to_path && NoteRelations.NOTE.test(link.to_path)) notes.add(link.to_path);
        }
        notes.delete(path);
        return notes.size;
    }

    static #sentence({ from_path, raw, sentence }: Link): NoteBacklink {
        const title = from_path
            .slice(from_path.lastIndexOf("/") + 1)
            .replace(NoteRelations.NOTE, "");
        const text = SentenceText.clean(sentence);
        const at = text.indexOf(raw);
        const [before, link, after] =
            at < 0 ? [text, "", ""] : [text.slice(0, at), raw, text.slice(at + raw.length)];
        return {
            path: from_path,
            title,
            before: PlainText.of(before),
            link: PlainText.of(link),
            after: PlainText.of(after),
        };
    }
}
