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

    // One note in the middle of a picture of no size, so a graph point is a screen point.
    function touched() {
        const element = document.createElement("canvas");
        let at = { x: 0, y: 0 };
        const held: { x: number; y: number }[] = [];
        const view = {
            tick: () => false,
            nodes: [{ path: "Beds.md", title: "Beds", radius: 20 }],
            lines: [],
            focused: null,
            node: () => view.nodes[0],
            positionOf: () => at,
            hit: (x: number, y: number) =>
                Math.hypot(x - at.x, y - at.y) <= 20 ? { kind: "node", path: "Beds.md" } : null,
            hold: (_path: string, x: number, y: number) => void held.push((at = { x, y })),
            place: vi.fn(async () => {}),
            putBack: vi.fn((_path: string, back: { x: number; y: number }) => void (at = back)),
        };
        const hooks = {
            open: vi.fn(),
            pick: vi.fn(),
            menu: vi.fn(),
            link: vi.fn(),
            ask: vi.fn(),
        };
        const canvas = new GraphCanvas(element, view as unknown as GraphView, hooks);
        const finger = (type: string, id: number, x: number, y: number, kind = "touch") => {
            const event = new MouseEvent(type, { clientX: x, clientY: y, button: 0 });
            Object.defineProperties(event, {
                pointerId: { value: id },
                pointerType: { value: kind },
            });
            element.dispatchEvent(event);
        };
        return { canvas, view, hooks, held, finger, at: () => at };
    }

    it("takes a finger that slides a little as a tap, and a mouse as a drag", () => {
        const { canvas, view, hooks, held, finger } = touched();
        finger("pointerdown", 1, 0, 0);
        finger("pointermove", 1, 8, 0);
        finger("pointerup", 1, 8, 0);
        expect(hooks.open).toHaveBeenCalledWith("Beds.md");
        expect(held).toEqual([]);
        expect(view.place).not.toHaveBeenCalled();

        finger("pointerdown", 1, 0, 0);
        finger("pointermove", 1, 11, 0);
        finger("pointerup", 1, 11, 0);
        expect(view.place).toHaveBeenCalledTimes(1);
        canvas.destroy();
    });

    it("drags with a mouse after a few pixels", () => {
        const { canvas, view, finger } = touched();
        finger("pointerdown", 1, 0, 0, "mouse");
        finger("pointermove", 1, 8, 0, "mouse");
        finger("pointerup", 1, 8, 0, "mouse");
        expect(view.place).toHaveBeenCalledTimes(1);
        canvas.destroy();
    });

    it("puts a note back that the first finger of a pinch began to move", () => {
        const { canvas, view, hooks, finger, at } = touched();
        finger("pointerdown", 1, 5, 0);
        finger("pointermove", 1, 25, 0);
        expect(at()).toEqual({ x: 20, y: 0 });
        finger("pointerdown", 2, 100, 0);
        finger("pointermove", 2, 160, 0);
        finger("pointerup", 2, 160, 0);
        finger("pointerup", 1, 25, 0);

        expect(view.putBack).toHaveBeenCalledWith("Beds.md", { x: 0, y: 0 });
        expect(at()).toEqual({ x: 0, y: 0 });
        expect(view.place).not.toHaveBeenCalled();
        expect(hooks.open).not.toHaveBeenCalled();
        canvas.destroy();
    });

    // Two taps in a row, the second one `apart` pixels from the first.
    function twice(waits: boolean, apart = 0, under: string | null = "Beds.md") {
        const made = touched();
        made.hooks.open.mockReturnValue(waits);
        made.finger("pointerdown", 1, 0, 0);
        made.finger("pointerup", 1, 0, 0);
        const hit = under === null ? null : { kind: "node", path: under };
        made.view.hit = () => hit as never;
        made.finger("pointerdown", 1, apart, 0);
        made.finger("pointerup", 1, apart, 0);
        return made;
    }

    it("opens the tapped note on the second tap, also when another came under the finger", () => {
        for (const under of ["Beds.md", "Rake.md", null]) {
            const { canvas, hooks } = twice(true, 15, under);
            expect(hooks.open.mock.calls, String(under)).toEqual([["Beds.md"], ["Beds.md"]]);
            expect(hooks.pick).not.toHaveBeenCalled();
            canvas.destroy();
        }
    });

    it("does nothing with a second tap after a tap that did all", () => {
        for (const under of ["Beds.md", "Rake.md", null]) {
            const { canvas, hooks } = twice(false, 0, under);
            expect(hooks.open.mock.calls, String(under)).toEqual([["Beds.md"]]);
            expect(hooks.pick).not.toHaveBeenCalled();
            canvas.destroy();
        }
    });

    it("opens a note once for three quick taps", () => {
        const { canvas, hooks, finger } = twice(true);
        finger("pointerdown", 1, 0, 0);
        finger("pointerup", 1, 0, 0);
        expect(hooks.open).toHaveBeenCalledTimes(2);
        canvas.destroy();
    });

    it("takes a tap far from the first one as a tap of its own", () => {
        const { canvas, hooks } = twice(true, 40, "Rake.md");
        expect(hooks.open.mock.calls).toEqual([["Beds.md"], ["Rake.md"]]);
        canvas.destroy();
    });

    it("takes a tap after a while as a tap of its own", () => {
        const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
        const { canvas, view, hooks, finger } = touched();
        finger("pointerdown", 1, 0, 0);
        finger("pointerup", 1, 0, 0);
        clock.mockReturnValue(2000);
        view.hit = () => ({ kind: "node", path: "Rake.md" });
        finger("pointerdown", 1, 0, 0);
        finger("pointerup", 1, 0, 0);
        expect(hooks.open.mock.calls).toEqual([["Beds.md"], ["Rake.md"]]);
        clock.mockRestore();
        canvas.destroy();
    });

    it("keeps a note at its place on the screen through a change of the picture", () => {
        const { canvas, view } = touched();
        canvas.camera.scale = 0.5;
        const before = canvas.camera.toScreen(view.positionOf());

        canvas.keepAt("Beds.md", () => {
            view.positionOf = () => ({ x: 300, y: -90 });
        });

        expect(canvas.camera.toScreen(view.positionOf())).toEqual(before);
        expect(canvas.camera.scale).toBe(0.5);
        canvas.destroy();
    });
});
