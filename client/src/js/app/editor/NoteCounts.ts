import type { CountedText } from "./CountedText";

/** The one place that counts what a note holds. */
export class NoteCounts {
    private static readonly WORDS_A_MINUTE = 200;
    // Signs that stand alone, such as a list mark, are no words.
    private static readonly WORD = /[\p{L}\p{N}]/u;
    // Only above this do several code points make one character.
    private static readonly JOINED = /[^\u0000-\u02ff]/;
    private static readonly READER = new Intl.Segmenter(undefined, { granularity: "grapheme" });

    static of(text: string): CountedText {
        const lines = text.split("\n");
        let words = 0;
        let characters = 0;
        for (const line of lines) {
            characters += NoteCounts.#characters(line);
            for (const part of line.split(/\s+/)) {
                if (NoteCounts.WORD.test(part)) words += 1;
            }
        }
        return { words, characters, lines: lines.length };
    }

    static sum(parts: string[]): CountedText {
        const all = { words: 0, characters: 0, lines: 0 };
        for (const text of parts) {
            // The line after a chosen line end has nothing chosen in it.
            const part = NoteCounts.of(text.replace(/\n$/, ""));
            all.words += part.words;
            all.characters += part.characters;
            all.lines += part.lines;
        }
        return all;
    }

    static minutes(words: number): number {
        return Math.max(1, Math.ceil(words / NoteCounts.WORDS_A_MINUTE));
    }

    static #characters(line: string): number {
        if (!NoteCounts.JOINED.test(line)) return line.length;
        let count = 0;
        for (const _ of NoteCounts.READER.segment(line)) count += 1;
        return count;
    }
}
