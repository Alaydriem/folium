import { highlightCode } from "@lezer/highlight";
import { CodeLanguage } from "./CodeLanguage";
import { CodeLook } from "./CodeLook";

/** The colors of a piece of code that is shown with no editor. */
export class CodeColors {
    static #mounted = false;

    /** The whole text in parts, each with the class of its color. */
    static async of(text: string, name: string): Promise<{ text: string; className: string }[]> {
        const language = CodeLanguage.of(name);
        if (!language) return [{ text, className: "" }];
        const support = await language.load();
        CodeColors.#mount();
        const parts: { text: string; className: string }[] = [];
        const tree = support.language.parser.parse(text);
        const methods = CodeLook.methods(tree);
        // Where the next piece starts in the text.
        let at = 0;
        highlightCode(
            text,
            tree,
            CodeLook.highlighters,
            (piece, className) => {
                let done = 0;
                for (const method of methods) {
                    const from = method.from - at;
                    const to = method.to - at;
                    if (from < done || to > piece.length) continue;
                    parts.push({ text: piece.slice(done, from), className });
                    const name = `${className} ${CodeLook.functionName}`.trim();
                    parts.push({ text: piece.slice(from, to), className: name });
                    done = to;
                }
                parts.push({ text: piece.slice(done), className });
                at += piece.length;
            },
            () => {
                parts.push({ text: "\n", className: "" });
                at += 1;
            },
        );
        return parts;
    }

    // An editor adds the rules of its colors itself; with no editor they are added here.
    static #mount(): void {
        if (CodeColors.#mounted) return;
        CodeColors.#mounted = true;
        const rules = document.createElement("style");
        rules.textContent = CodeLook.rules();
        document.head.append(rules);
    }
}
