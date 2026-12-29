import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import type { Extension } from "@codemirror/state";

/** How the text of a note is read as Markdown. */
export class NoteMarkdown {
    static extension(): Extension {
        return markdown({
            base: markdownLanguage,
            addKeymap: false,
            codeLanguages: languages,
            // Text in angle brackets is a stage direction, never a block of HTML.
            extensions: { remove: ["HTMLBlock", "HTMLTag"] },
        });
    }
}
