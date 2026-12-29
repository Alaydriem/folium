import { vi } from "vitest";

/**
 * Places the parts of the list of a phone, which jsdom does not lay out: the title, then each
 * notebook with its row and the rows of its files.
 */
export class FakeLayout {
    private static readonly TITLE = 56;
    private static readonly ROW = 56;

    static install(): void {
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
            this: Element,
        ) {
            const list = document.querySelector("[data-scroller]");
            if (!list || this === list) return new DOMRect();
            let y = FakeLayout.TITLE - list.scrollTop;
            for (const block of list.querySelectorAll("[data-block]")) {
                const rows = block.querySelector<HTMLElement>("[role=tree] > div");
                const height = FakeLayout.ROW + (parseFloat(rows?.style.height ?? "") || 0);
                if (this === block) return new DOMRect(0, y, 0, height);
                if (block.contains(this)) return new DOMRect(0, y + FakeLayout.ROW, 0, 0);
                y += height;
            }
            return new DOMRect();
        });
    }
}
