import { describe, expect, it } from "vitest";
import { NoteCounts } from "../../js/app/editor/NoteCounts";

describe("the counts of a note", () => {
    it("finds one empty line in an empty note", () => {
        expect(NoteCounts.of("")).toEqual({ words: 0, characters: 0, lines: 1 });
    });

    it("counts no sign that stands alone as a word", () => {
        const { words, lines } = NoteCounts.of("# Beds\n\n- [ ] Water the mint -- now");
        expect(words).toBe(5);
        expect(lines).toBe(3);
    });

    it("counts a character as a reader sees it, and no line end", () => {
        // The accent is a code point of its own, and three code points make the farmer.
        const text = "Cre\u0300me \u{1F469}\u200D\u{1F33E}\nx";
        expect(NoteCounts.of(text).characters).toBe(8);
    });

    it("adds the parts of a selection", () => {
        expect(NoteCounts.sum(["Mint", "Basil bed"])).toEqual({
            words: 3,
            characters: 13,
            lines: 2,
        });
        // A triple click takes the line end along, but only one line is chosen.
        expect(NoteCounts.sum(["Mint\n"]).lines).toBe(1);
        expect(NoteCounts.sum(["Mint\n\n"]).lines).toBe(2);
        expect(NoteCounts.sum([])).toEqual({ words: 0, characters: 0, lines: 0 });
    });

    it("counts 200 words as one minute, and never less than one", () => {
        expect(NoteCounts.minutes(0)).toBe(1);
        expect(NoteCounts.minutes(200)).toBe(1);
        expect(NoteCounts.minutes(201)).toBe(2);
        expect(NoteCounts.minutes(700)).toBe(4);
    });

    it("counts a very long note without a wait", () => {
        const text = "Water the mint in the north bed.\n".repeat(32_000);
        const started = performance.now();
        expect(NoteCounts.of(text).words).toBe(7 * 32_000);
        expect(performance.now() - started).toBeLessThan(300);
    });
});
