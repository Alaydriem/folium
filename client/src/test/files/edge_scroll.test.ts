import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EdgeScroll } from "../../js/app/files/EdgeScroll";

describe("the edge of a list", () => {
    let box: HTMLDivElement;
    let edge: EdgeScroll;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        box = document.body.appendChild(document.createElement("div"));
        box.getBoundingClientRect = () => new DOMRect(0, 100, 200, 300);
        box.scrollTop = 500;
        edge = new EdgeScroll();
    });

    afterEach(() => {
        edge.stop();
        box.remove();
        vi.useRealTimers();
    });

    const moved = (y: number) => {
        box.scrollTop = 500;
        edge.at(box, y);
        vi.advanceTimersByTime(200);
        return box.scrollTop - 500;
    };

    it("the_edge_scrolls", () => {
        expect(moved(105)).toBeLessThan(0);
        expect(moved(395)).toBeGreaterThan(0);
        expect(moved(250)).toBe(0);
        expect(moved(50)).toBe(0);
        expect(moved(450)).toBe(0);
    });

    it("starts its upper edge below what lies over the list", () => {
        edge.at(box, 205, 100);
        vi.advanceTimersByTime(160);

        expect(box.scrollTop).toBeLessThan(500);
    });

    it("goes on with no new event, at the same speed, and ends with stop", () => {
        edge.at(box, 395);
        vi.advanceTimersByTime(160);
        const one = box.scrollTop - 500;
        // The same place said again must not add a second motion.
        edge.at(box, 395);
        vi.advanceTimersByTime(160);
        expect(box.scrollTop - 500).toBe(2 * one);

        edge.stop();
        vi.advanceTimersByTime(160);
        expect(box.scrollTop - 500).toBe(2 * one);
    });

    it("ends when the list goes away", () => {
        edge.at(box, 395);
        box.remove();
        vi.advanceTimersByTime(160);

        expect(box.scrollTop).toBe(500);
    });
});
