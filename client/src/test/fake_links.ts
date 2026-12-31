import type { Link, ResolvedLink } from "../js/bindings";

/** A small copy of the link rules, enough for sample data. The real rules are in Rust. */
export class FakeLinks {
    private static readonly PATTERN = /\[\[([^\]|#]+)(#[^\]|]+)?(\|[^\]]+)?\]\]/g;

    /** The link for a file that is added to a note in `folder`. */
    static added(folder: string, path: string): string {
        const name = path.slice(path.lastIndexOf("/") + 1);
        const embeds = /\.(png|jpe?g|gif|webp|svg|html?)$/i.test(name);
        const label = embeds ? name.slice(0, name.lastIndexOf(".")) : name;
        const address = path
            .slice(folder ? folder.length + 1 : 0)
            .replace(/[ ()#%]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`);
        return `${embeds ? "!" : ""}[${label}](${address})`;
    }

    static resolve(raw: string, paths: readonly string[], fromPath = ""): ResolvedLink {
        const address = /^!?\[[^\]]*\]\((.*)\)$/.exec(raw)?.[1];
        if (address !== undefined) {
            const folder = FakeLinks.folder(fromPath);
            const path = `${folder ? `${folder}/` : ""}${decodeURIComponent(address.replace(/^<|>$/g, ""))}`;
            return {
                path: paths.includes(path) ? path : null,
                heading: null,
                choices: [],
                places: [],
            };
        }
        const [target, heading] = raw
            .replace(/^!?\[\[|\]\]$/g, "")
            .split("|")[0]
            .split("#");
        const wanted = [target, `${target}.md`];
        const choices = paths.filter((path) =>
            wanted.some((name) => path === name || path.endsWith(`/${name}`)),
        );
        choices.sort((a, b) => a.length - b.length || a.localeCompare(b));
        return {
            path: choices[0] ?? null,
            heading: heading ?? null,
            choices: choices.length > 1 ? choices : [],
            places: [],
        };
    }

    static inNote(fromPath: string, text: string, paths: readonly string[]): Link[] {
        return Array.from(text.matchAll(FakeLinks.PATTERN), (match) => ({
            from_path: fromPath,
            to_path: FakeLinks.resolve(match[0], paths).path,
            raw: match[0],
            start: match.index,
            end: match.index + match[0].length,
            sentence: FakeLinks.lineAround(text, match.index),
            choices: [],
        }));
    }

    static title(path: string): string {
        return path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");
    }

    static folder(path: string): string {
        return path.slice(0, Math.max(path.lastIndexOf("/"), 0));
    }

    private static lineAround(text: string, index: number): string {
        const start = text.lastIndexOf("\n", index) + 1;
        const end = text.indexOf("\n", index);
        return text.slice(start, end < 0 ? text.length : end);
    }
}
