import type { RepoColor } from "../../js/bindings/RepoColor";
import { RepoDye } from "../repos/RepoDye";

// The token of the look for the mark of a repo.
export class RepoMark {
    static of(look: { color: RepoColor; dye?: string | null } | null | undefined): string {
        return RepoDye.of(look);
    }
}
