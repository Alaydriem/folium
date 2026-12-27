import { describe, expect, it } from "vitest";
import { HitText } from "../../components/search/HitText";
import { PlainHit } from "../../components/search/PlainHit";
import type { SearchHit } from "../../js/bindings";

// The line with each found part in braces, after the signs are taken away.
function shown(excerpt: string, query: string): string {
    const ranges: [number, number][] = [];
    const low = excerpt.toLowerCase();
    for (let at = low.indexOf(query); at >= 0; at = low.indexOf(query, at + query.length)) {
        ranges.push([at, at + query.length]);
    }
    const plain = PlainHit.of({ excerpt, ranges } as SearchHit);
    return HitText.parts(plain.excerpt, plain.ranges)
        .map((part) => (part.found ? `{${part.text}}` : part.text))
        .join("");
}

describe("a result line", () => {
    it.each([
        ["The **beds** change, the *soil* too.", "beds", "The {beds} change, the soil too."],
        ["## The **bed**s", "bed", "The {bed}s"],
        ["- [ ] Cover the `bed`", "bed", "Cover the {bed}"],
        ["Cover the [[Beds/South bed]].", "bed", "Cover the South {bed}."],
        ["Cover the [[Beds/South bed|south side]].", "side", "Cover the south {side}."],
        [
            "Feeds [[Tools/Greenhouse]] and [[Beds/North]].",
            "beds",
            "Feeds Greenhouse and {Beds}/North.",
        ],
        ["See [[Old/Plan|the plan]].", "old", "See {Old}/Plan."],
        ["A [seed list](https://example.org/seeds) here", "seed", "A {seed} list here"],
        ["A [list](https://example.org/seeds) here", "seeds", "A https://example.org/{seeds} here"],
        ["2 * 3 and snake_case_name", "case", "2 * 3 and snake_{case}_name"],
    ])("shows %s without its signs", (excerpt, query, wanted) => {
        expect(shown(excerpt, query)).toBe(wanted);
    });
});
