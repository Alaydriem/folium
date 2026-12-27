import { describe, expect, it } from "vitest";
import { ConflictExcerpt } from "../../components/sync/ConflictExcerpt";

const marked = (lines: { text: string; found: boolean }[][]) =>
    lines.map((parts) => parts.map((p) => (p.found ? `[${p.text}]` : p.text)).join(""));

describe("conflict excerpt", () => {
    it("shows only the lines that differ, with the changed words marked", () => {
        const excerpt = ConflictExcerpt.of(
            "# Water\n\nStart with the seed trays, then water the herbs\nEnd.\n",
            "# Water\r\n\r\nStart with the seed trays, then cover the beds\r\nEnd.\r\n",
        );
        expect(marked(excerpt.mine)).toEqual(["Start with the seed trays, then [water the herbs]"]);
        expect(marked(excerpt.other)).toEqual(["Start with the seed trays, then [cover the beds]"]);
    });

    it("leaves out unchanged lines between two changes", () => {
        const excerpt = ConflictExcerpt.of("a one\nsame\nb one", "a two\nsame\nb two");
        expect(marked(excerpt.mine)).toEqual(["a [one]", "b [one]"]);
        expect(marked(excerpt.other)).toEqual(["a [two]", "b [two]"]);
    });

    it("marks a whole line that only one side has", () => {
        const excerpt = ConflictExcerpt.of("a\n", "a\nnew line\n");
        expect(marked(excerpt.mine)).toEqual([]);
        expect(marked(excerpt.other)).toEqual(["[new line]"]);
    });

    it("cuts a long difference and says so", () => {
        const many = Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n");
        const excerpt = ConflictExcerpt.of(many, "x");
        expect(excerpt.mine).toHaveLength(6);
        expect(excerpt.more).toBe(true);
    });
});
