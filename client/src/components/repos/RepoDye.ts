import type { RepoColor } from "../../js/bindings/RepoColor";

export class RepoDye {
    private static readonly tokens: Record<RepoColor, string> = {
        Purple: "var(--color-plum)",
        Red: "var(--color-clay)",
        Blue: "var(--color-water)",
        Green: "var(--color-leaf)",
        Orange: "var(--color-accent)",
    };

    static of(color: RepoColor | null): string {
        return color ? RepoDye.tokens[color] : "var(--color-quiet)";
    }
}
