import type { Dye } from "../../js/bindings/Dye";
import type { RepoColor } from "../../js/bindings/RepoColor";
import { IconChoices } from "../look/panels/IconChoices";
import type { IconName } from "../look/parts/IconName";

// The color and the icon of a notebook, from what is saved about it.
export class RepoDye {
    // In the order of the picker.
    private static readonly dyes: Record<Dye, string> = {
        Red: "var(--color-clay)",
        Orange: "var(--color-accent)",
        Yellow: "var(--color-sun)",
        Olive: "var(--color-olive)",
        Green: "var(--color-leaf)",
        Mint: "var(--color-mint)",
        Teal: "var(--color-water)",
        Blue: "var(--color-blue)",
        Purple: "var(--color-plum)",
        Pink: "var(--color-pink)",
        Sand: "var(--color-sand)",
        Gray: "var(--color-gray)",
    };

    // The colors of a list that names no new one.
    private static readonly colors: Record<RepoColor, string> = {
        Purple: "var(--color-plum)",
        Red: "var(--color-clay)",
        Blue: "var(--color-water)",
        Green: "var(--color-leaf)",
        Orange: "var(--color-accent)",
    };

    static readonly ALL = Object.keys(RepoDye.dyes) as Dye[];

    static of(look: { color: RepoColor; dye?: string | null } | null | undefined): string {
        if (!look) return "var(--color-quiet)";
        const dye = RepoDye.ALL.find((name) => name === look.dye);
        return dye ? RepoDye.dyes[dye] : RepoDye.colors[look.color];
    }

    // The color of the picker that is seen, also for a list that names no new one.
    static name(look: { color: RepoColor; dye?: string | null }): Dye | undefined {
        const seen = RepoDye.of(look);
        return (
            RepoDye.ALL.find((dye) => dye === look.dye) ??
            RepoDye.ALL.find((dye) => RepoDye.dyes[dye] === seen)
        );
    }

    static icon(look: { icon?: string | null }): IconName {
        return (IconChoices.icons.find((name) => name === look.icon) ?? "book") as IconName;
    }

    // Null without an icon of its own, so that the mark stays a plain shape.
    static shownIcon(look: { icon?: string | null }): IconName | null {
        return look.icon ? RepoDye.icon(look) : null;
    }
}
