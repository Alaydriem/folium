import type { SceneLine } from "../../js/app/graph/SceneLine";

/** What the card under the graph says of one note. */
export class PhoneLinks {
    static label(of: string, lines: Pick<SceneLine, "a" | "b">[]): string {
        const near = new Set(lines.flatMap(({ a, b }) => (a === of ? [b] : b === of ? [a] : [])));
        if (near.size === 0) return "No linked notes";
        const folders = new Set(
            [...near].map((path) => path.slice(0, Math.max(0, path.lastIndexOf("/")))),
        ).size;
        const notes = near.size === 1 ? "1 linked note" : `${near.size} linked notes`;
        return `${notes} in ${folders === 1 ? "1 folder" : `${folders} folders`}`;
    }
}
