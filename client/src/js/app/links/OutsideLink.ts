import type { EntryKind } from "../../bindings";

/** A link that opens a file of a notebook from another app. */
export class OutsideLink {
    static of(notebook: string, path: string, kind: EntryKind): string {
        const form = kind === "Note" || kind === "Text" ? "f" : "a";
        const inside = path.split("/").map(OutsideLink.code).join("/");
        return `folium://notebook/${OutsideLink.code(notebook)}/${form}/${inside}`;
    }

    // Other apps end a link at some of the signs that encodeURIComponent leaves as they are.
    private static code(part: string): string {
        return encodeURIComponent(part).replace(
            /[!'()*]/g,
            (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`,
        );
    }
}
