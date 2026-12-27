import type { ArtifactItem } from "../../js/bindings";
import type { PreviewKind } from "../look/parts/PreviewKind";

/** The drawn picture that stands in for a file that has no preview. */
export class StandIn {
    private static readonly PAGES: PreviewKind[] = ["chart", "beds", "clock", "moon"];

    // The same path always gets the same picture.
    static of(item: Pick<ArtifactItem, "path" | "kind">): PreviewKind {
        if (item.kind === "Pdf") return "list";
        const sum = [...item.path].reduce((total, letter) => total + letter.codePointAt(0)!, 0);
        return StandIn.PAGES[sum % StandIn.PAGES.length];
    }
}
