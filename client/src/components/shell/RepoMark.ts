import type { RepoColor } from "../../js/bindings/RepoColor";

// The token of the look for each color that a repo can have.
export class RepoMark {
    private static readonly tokens: Record<RepoColor, string> = {
        Purple: "var(--color-plum)",
        Red: "var(--color-clay)",
        Blue: "var(--color-water)",
        Green: "var(--color-leaf)",
        Orange: "var(--color-accent)",
    };

    static of(color: RepoColor | null | undefined): string {
        return color ? RepoMark.tokens[color] : "var(--color-quiet)";
    }
}
