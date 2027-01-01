import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import type { Extension } from "@codemirror/state";
import { HtmlBlockRule } from "../html/HtmlBlockRule";

/** How the text of a note is read as Markdown. */
export class NoteMarkdown {
    static extension(): Extension {
        return markdown({
            base: markdownLanguage,
            addKeymap: false,
            codeLanguages: (info) => NoteMarkdown.language(info),
            // Most text in angle brackets is a stage direction, so the rules of Markdown for HTML
            // go, and a block starts only at a tag that a note can show.
            extensions: [{ remove: ["HTMLBlock", "HTMLTag"] }, HtmlBlockRule.config],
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
