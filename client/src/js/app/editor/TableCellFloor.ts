/**
 * A copy of the words of a cell that nobody sees. It has no height, and keeps the column as wide as
 * its longest words. The words are drawn by the style, so that a copy, a search and a screen
 * reader do not find them.
 */
export class TableCellFloor {
    // The signs around words with a format. An open cell shows them, and has to have room for them,
    // or a short word would get a second line.
    private static readonly SIGNS: Readonly<Record<string, string>> = {
        "cm-strong": "****",
        "cm-em": "**",
        "cm-strike": "~~~~",
        "cm-inline-code": "``",
    };

    static of(shown: HTMLElement): HTMLElement {
        const floor = shown.cloneNode(true) as HTMLElement;
        floor.className = "cm-cell-floor";
        floor.setAttribute("aria-hidden", "true");
        // The picture itself keeps its column open. Only a width in the note can be more than that.
        for (const box of floor.querySelectorAll<HTMLElement>(".cm-html-image")) {
            const room = document.createElement("span");
            room.className = "cm-cell-room";
            if (box.style.width.endsWith("px")) room.style.width = box.style.width;
            box.replaceWith(room);
        }
        for (const [look, signs] of Object.entries(TableCellFloor.SIGNS)) {
            for (const part of floor.querySelectorAll(`.${look}`)) part.append(signs);
        }
        const words = document.createTreeWalker(floor, NodeFilter.SHOW_TEXT);
        const found: Text[] = [];
        while (words.nextNode()) found.push(words.currentNode as Text);
        for (const text of found) {
            const drawn = document.createElement("span");
            drawn.dataset.words = text.data;
            text.replaceWith(drawn);
        }
        for (const part of floor.querySelectorAll<HTMLElement>("[class]")) {
            part.classList.remove("cm-link", "cm-link-missing");
            delete part.dataset.at;
        }
        return floor;
    }
}
