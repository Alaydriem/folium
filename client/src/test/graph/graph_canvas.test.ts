import { afterEach, describe, expect, it, vi } from "vitest";
import { GraphCanvas } from "../../js/app/graph/GraphCanvas";
import type { GraphView } from "../../js/app/graph/GraphView";

describe("graph canvas", () => {
    afterEach(() => void vi.unstubAllGlobals());

    it("has a pixel for each pixel of the screen, also after the screen scale changes", async () => {
        const scales = new EventTarget();
        vi.stubGlobal("matchMedia", () => scales);
        vi.stubGlobal("devicePixelRatio", 1.25);
        const element = document.createElement("canvas");
        let width = 280;
        Object.defineProperty(element, "clientWidth", { get: () => width });
        Object.defineProperty(element, "clientHeight", { get: () => 176 });
        const view = { tick: () => false, nodes: [], lines: [], focused: null } as unknown;
        const canvas = new GraphCanvas(element, view as GraphView, {
            open: () => {},
            pick: () => {},
            menu: () => {},
            link: () => {},
            ask: () => {},
        });

        await vi.waitFor(() => expect([element.width, element.height]).toEqual([350, 220]));

        vi.stubGlobal("devicePixelRatio", 2);
        scales.dispatchEvent(new Event("change"));
        await vi.waitFor(() => expect([element.width, element.height]).toEqual([560, 352]));

        // A size that changed with no report from the page is taken at the next picture.
        width = 300;
        canvas.draw();
        await vi.waitFor(() => expect(element.width).toBe(600));
        canvas.destroy();
    });
});
