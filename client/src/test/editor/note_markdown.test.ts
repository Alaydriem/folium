import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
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

describe("the blocks of HTML", () => {
    // The text of each block that the parser finds.
    const blocks = (text: string) => {
        const state = EditorState.create({ doc: text, extensions: NoteMarkdown.extension() });
        const found: string[] = [];
        ensureSyntaxTree(state, text.length, 5000)!.iterate({
            enter: (node) => {
                if (node.name !== "HTMLBlock") return true;
                found.push(text.slice(node.from, node.to));
                return false;
            },
        });
        return found;
    };

    it.each([
        ["a\n<div>\nb\n</div>\n\nc", ["<div>\nb\n</div>"]],
        ["<h1 align='center'>a</h1>\nb", ["<h1 align='center'>a</h1>\nb"]],
        ["<pre>\na\n\nb\n</pre>\nc", ["<pre>\na\n\nb\n</pre>"]],
        ["a\n\n<img src='a.png'>\n\nb", ["<img src='a.png'>"]],
        ["<a href='b.md'><img src='a.png'></a> <img src='c.png'>", 1],
        ["<picture>\n<img src='a.png'>\n</picture>", 1],
        ["   <p>a</p>", ["<p>a</p>"]],
    ])("finds them in %j", (text, wanted) => {
        const found = blocks(text);
        if (typeof wanted === "number") expect(found).toHaveLength(wanted);
        else expect(found).toEqual(wanted);
    });

    it.each([
        "a\n<img src='a.png'>\nb",
        "<a href='b.md'>words</a>",
        "<kbd>a</kbd>",
        "</div>",
        "```\n<div>a</div>\n```",
        "    <div>a</div>",
        "| a |\n|---|\n| <div>a</div> |",
        "- a\n\n  <div>b</div>",
        "> <div>a</div>",
        "<looking at the camera>",
        "<center stage>",
        "<!-- a -->",
    ])("finds none in %j", (text) => {
        expect(blocks(text)).toEqual([]);
    });
});
