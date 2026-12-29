import { parse } from "svelte/compiler";
import { describe, expect, test } from "vitest";

// Reads the syntax tree, so that names in code, comments and imports are never taken for words
// of the page.
class Words {
    // A word of its own. A part of a name such as `data-repo`, `repo_id` or `repo.git` is not.
    private static readonly BANNED = /(?<![\w\-./@])(repos?|github|gitlab)(?![\w\-/]|\.\w)/i;
    // Attributes whose text a person sees or hears, even when it is one small word.
    private static readonly SAID = ["alt", "aria-label", "label", "placeholder", "text", "title"];
    private static readonly UNSEEN = /^(class|style|data-.*)$/;
    private static readonly LOGS = ["debug", "info", "logError", "trace", "warn"];

    private readonly found: string[] = [];

    static banned(file: string, source: string): string[] {
        const words = new Words();
        const whole = file.endsWith(".ts") ? `<script lang="ts">${source}</script>` : source;
        const root = parse(whole, { modern: true });
        words.walk([root.module, root.instance, root.fragment]);
        return words.found.map((text) => `${file}: ${text}`);
    }

    // A lone small word in code is a name, such as a kind or a key, and no text.
    private check(text: string, said: boolean): void {
        const shown = text.replace(/\s+/g, " ").trim();
        if (!said && !/\s|^[A-Z]/.test(shown)) return;
        if (Words.BANNED.test(shown)) this.found.push(shown);
    }

    private walk(node: any): void {
        if (Array.isArray(node)) return node.forEach((one) => this.walk(one));
        if (!node || typeof node !== "object") return;
        switch (node.type) {
            case "ImportDeclaration":
            case "ImportExpression":
                return;
            case "CallExpression":
                if (Words.LOGS.includes(node.callee.name)) return;
                break;
            case "Attribute":
                return this.attribute(node);
            case "Text":
                return this.check(node.data, true);
            case "Literal":
                if (typeof node.value === "string") this.check(node.value, false);
                return;
            case "TemplateLiteral":
                this.check(node.quasis.map((part: any) => part.value.cooked).join("0"), false);
                return this.walk(node.expressions);
        }
        Object.values(node).forEach((child) => this.walk(child));
    }

    private attribute(node: any): void {
        if (Words.UNSEEN.test(node.name)) return;
        for (const part of [node.value].flat()) {
            if (part?.type === "Text") this.check(part.data, Words.SAID.includes(node.name));
            else this.walk(part);
        }
    }
}

const sources = import.meta.glob<string>(
    ["../components/**/*.{svelte,ts}", "../js/app/**/*.{svelte,ts}"],
    { query: "?raw", import: "default", eager: true },
);

describe("words of the page", () => {
    test("no_visible_word_says_repo", () => {
        const files = Object.entries(sources);

        expect(files.length).toBeGreaterThan(100);
        expect(files.flatMap(([file, source]) => Words.banned(file, source))).toEqual([]);
    });

    test("finds a word in markup, in an attribute and in a string, and passes over code", () => {
        const page = `<script lang="ts">
    import { RepoRow } from "./repo";
    // The repo of the page.
    const repo = { kind: "repos" };
    await warn("the repo was not read", { repo_id: repo });
</script>
<p class="repo" data-repo={repo.kind}>Your repos</p>
<Field label="repo" title={repo ?? "Not on GitHub"} />`;

        expect(Words.banned("a.svelte", page)).toEqual([
            "a.svelte: Your repos",
            "a.svelte: repo",
            "a.svelte: Not on GitHub",
        ]);
        expect(Words.banned("a.ts", "export const said = `${1} repos are cloned.`;")).toEqual([
            "a.ts: 0 repos are cloned.",
        ]);
    });
});
