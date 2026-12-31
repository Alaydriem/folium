/** Which edge of the page area takes a drop, for a mouse and for a finger. */
export class DropEdge {
    // The part of the width at each edge that takes a tab.
    static readonly TAB = 0.25;
    // A file takes less, so that the text of a note stays free for links.
    static readonly FILE = 0.125;
    // The least width of an edge for a file, in pixels.
    static readonly LEAST = 72;

    static side(
        x: number,
        box: { left: number; width: number },
        of: "tab" | "file",
    ): "left" | "right" | null {
        const edge =
            of === "tab"
                ? box.width * DropEdge.TAB
                : Math.max(box.width * DropEdge.FILE, DropEdge.LEAST);
        const at = x - box.left;
        if (at < edge) return "left";
        return at > box.width - edge ? "right" : null;
    }
}
