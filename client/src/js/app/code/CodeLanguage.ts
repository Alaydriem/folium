import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";

/** The language of a code file, by the name of the file. */
export class CodeLanguage {
    // Plain text, whatever a list of languages makes of these endings.
    static readonly #plain = /\.(txt|log)$/i;

    static of(name: string): LanguageDescription | null {
        if (CodeLanguage.#plain.test(name)) return null;
        // As it is first: some names in the list have capital letters.
        return (
            LanguageDescription.matchFilename(languages, name) ??
            LanguageDescription.matchFilename(languages, name.toLowerCase())
        );
    }
}
