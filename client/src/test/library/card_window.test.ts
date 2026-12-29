import { describe, expect, it } from "vitest";
import { CardWindow } from "../../components/library/CardWindow";

// Four columns, so the first row holds three cards: the first one is two columns wide. A row is
// 100 px and the gap 20 px; the first row is 200 px. The screen is 600 px high.
const at = (count: number, top: number, columns = 4) =>
    CardWindow.of(count, columns, 100, 200, 20, top, 600);

describe("the cards that are in the page", () => {
    it("takes the first screen and the one below it", () => {
        // The rows start at 0, 220, 340 and so on; the last one before 1200 is the tenth.
        expect(at(5000, 0)).toEqual({ from: 0, to: 39, before: 0, after: 148_920 });
    });

    it("takes one screen above and below in the middle", () => {
        const middle = at(5000, 60_000);
        expect(middle).toEqual({ from: 1975, to: 2039, before: 59_380, after: 88_920 });
        // The spacers and the rows together are as high as the whole list.
        expect(middle.before + 16 * 120 - 20 + middle.after).toBe(150_200);
    });

    it("stops at the last card, also for a place past the end", () => {
        const end = at(5000, 10_000_000);
        expect(end.to).toBe(5000);
        expect(end.after).toBe(0);
        expect(end.from).toBeGreaterThan(4900);
    });

    it("takes every card when they fill less than one screen", () => {
        expect(at(7, 0)).toEqual({ from: 0, to: 7, before: 0, after: 0 });
        expect(at(0, 0)).toEqual({ from: 0, to: 0, before: 0, after: 0 });
    });

    it("counts the wide first card as two columns", () => {
        // The second row starts with the fourth card, and the third with the eighth.
        expect(CardWindow.of(100, 4, 100, 200, 20, 940, 100).from).toBe(23);
        expect(CardWindow.of(100, 2, 100, 200, 20, 940, 100).from).toBe(11);
    });

    it("moves the cards to other rows when the number of columns changes", () => {
        expect(at(5000, 6000, 4)).not.toEqual(at(5000, 6000, 2));
        expect(at(5000, 0, 2).to).toBe(19);
    });

    it("takes a first batch while the page has no measures", () => {
        expect(CardWindow.of(5000, 0, 0, 0, 0, 0, 0)).toEqual({
            from: 0,
            to: 48,
            before: 0,
            after: 0,
        });
    });
});
