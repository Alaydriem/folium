import { describe, expect, it } from "vitest";
import { NoteMarkdown } from "../../js/app/editor/NoteMarkdown";

describe("the language of a code block", () => {
    it.each([
        ["py", "Python"],
        ["PY", "Python"],
        ["rs", "Rust"],
        ["mjs", "JavaScript"],
        ["kt", "Kotlin"],
        ["ps1", "PowerShell"],
        ["yaml", "YAML"],
        ["js", "JavaScript"],
        ["python", "Python"],
    ])("reads %s as %s", (word, name) => {
        expect(NoteMarkdown.language(word)?.name).toBe(name);
    });

    it("has none for an unknown word", () => {
        expect(NoteMarkdown.language("compost")).toBeNull();
    });
});
