import { describe, expect, it } from "vitest";
import { CodeLanguage } from "../../js/app/code/CodeLanguage";

describe("the language of a file", () => {
    it.each([
        ["water.py", "Python"],
        ["labels.mjs", "JavaScript"],
        ["beds.json", "JSON"],
        ["index.php", "PHP"],
        ["main.rs", "Rust"],
        ["WATER.PY", "Python"],
    ])("reads %s as %s", (name, language) => {
        expect(CodeLanguage.of(name)?.name).toBe(language);
    });

    it.each(["seed order.txt", "SEED ORDER.TXT", "rain.log", "beds.unknown", "shed list"])(
        "has no language for %s",
        (name) => {
            expect(CodeLanguage.of(name)).toBeNull();
        },
    );
});
