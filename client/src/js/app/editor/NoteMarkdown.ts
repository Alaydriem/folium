import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import type { Extension } from "@codemirror/state";

/** How the text of a note is read as Markdown. */
export class NoteMarkdown {
    static extension(): Extension {
        return markdown({
            base: markdownLanguage,
            addKeymap: false,
            codeLanguages: (info) => NoteMarkdown.language(info),
            // Text in angle brackets is a stage direction, never a block of HTML.
            extensions: { remove: ["HTMLBlock", "HTMLTag"] },
        });
    }

    // By name or alias first. Then by file ending, as people write `py` or `rs` after the marks.
    static language(info: string): LanguageDescription | null {
        const named = LanguageDescription.matchLanguageName(languages, info);
        if (named) return named;
        const ending = info.toLowerCase();
        return languages.find((language) => language.extensions.includes(ending)) ?? null;
    }
}
