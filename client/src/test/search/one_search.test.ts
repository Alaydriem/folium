import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The page has no matching code of its own. These lines match text for another reason.
const ALLOWED: { file: string; holds: string }[] = [
    // The letter that jumps in a menu.
    { file: "js/app/overlay/Menu.ts", holds: ".startsWith(wanted)" },
    // It draws the typed words in a row that the search already found.
    { file: "js/app/search/TypedMarks.ts", holds: 'unit.normalize("NFD")' },
    // The names of operating systems, not words that a person typed.
    { file: "js/app/utils/PlatformDetector.ts", holds: 'typeStr.includes("' },
    { file: "js/app/utils/PlatformDetector.ts", holds: '["windows", "macos"].includes(' },
    // The ending of a kind of code, such as "py", in the list of its language.
    { file: "js/app/editor/NoteMarkdown.ts", holds: "language.extensions.includes(ending)" },
    // The ending of a file, such as "py", in the list of endings that hold text.
    { file: "js/app/files/TextEndings.ts", holds: "TextEndings.ENDINGS.includes(" },
];

// The sources of the page. Another folder can be given, to see the guard fail on a broken copy.
const root = process.env.FOLIUM_GUARD_PAGE ?? resolve("src");

const files = readdirSync(root, { recursive: true, encoding: "utf-8" })
    .map((name) => name.replaceAll("\\", "/"))
    .filter((name) => /\.(ts|js|svelte)$/.test(name) && !name.startsWith("test/"));

// The lines that look for one text in another that was made lower case, on that line or the one
// before, and the lines that take accents apart.
function matching(source: string): { line: number; text: string }[] {
    const lines = source.split("\n");
    const lower = /\.to(Locale)?LowerCase\(/;
    return lines.flatMap((text, at) => {
        const looks = /\.(includes|startsWith|indexOf)\(/.test(text);
        const lowered = lower.test(text) || lower.test(lines[at - 1] ?? "");
        return (looks && lowered) || /\.normalize\(["']NF/.test(text)
            ? [{ line: at + 1, text: text.trim() }]
            : [];
    });
}

describe("one search for the whole page", () => {
    it("sees the ways that text is matched by", () => {
        const seen = [
            "names.filter((name) => name.toLowerCase().includes(words));",
            "const low = name.toLocaleLowerCase();\nreturn low.startsWith(words);",
            "return name.toLowerCase().indexOf(words) >= 0;",
            'const bare = name.normalize("NFD");',
        ];
        expect(seen.filter((source) => matching(source).length === 0)).toEqual([]);
        expect(matching("return list.indexOf(entry);")).toEqual([]);
    });

    it("has no second matcher", () => {
        expect(files.length).toBeGreaterThan(100);
        const found = files.flatMap((name) =>
            matching(readFileSync(resolve(root, name), "utf-8"))
                .filter(
                    ({ text }) => !ALLOWED.some((a) => a.file === name && text.includes(a.holds)),
                )
                .map(({ line, text }) => `${name}:${line} ${text}`),
        );
        expect(found).toEqual([]);
    });
});
