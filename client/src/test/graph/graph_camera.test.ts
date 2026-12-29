import { describe, expect, it } from "vitest";
import { GraphCamera } from "../../js/app/graph/GraphCamera";

describe("graph camera", () => {
    it("keeps as much height free as it is told to", () => {
        const camera = new GraphCamera();
        camera.width = 280;
        camera.height = 176;
        const points = [
            { x: 0, y: 0 },
            { x: 0, y: 224 },
        ];

        camera.roomY = 64;
        camera.fit(points);

        expect(camera.scale).toBe(0.5);
    });

    it("puts a point of the graph at a place on the screen, at the scale that it has", () => {
        const camera = new GraphCamera();
        camera.width = 400;
        camera.height = 300;
        camera.scale = 0.5;

        camera.hold({ x: 120, y: -40 }, { x: 50, y: 260 });

        expect(camera.toScreen({ x: 120, y: -40 })).toEqual({ x: 50, y: 260 });
        expect(camera.scale).toBe(0.5);
    });
});

describe("graph camera with a frame", () => {
    it("keeps each dot and its name clear of what lies over the picture", () => {
        const camera = new GraphCamera();
        camera.width = 1000;
        camera.height = 800;
        camera.frame = { top: 60, right: 300, bottom: 40, left: 0 };
        const points = [
            { x: -900, y: -300 },
            { x: 700, y: 400 },
            { x: 0, y: 0 },
        ];
        const reach = [
            { side: 80, up: 8, down: 30 },
            { side: 50, up: 11, down: 33 },
            { side: 20, up: 5, down: 27 },
        ];

        camera.fit(points, reach);

        const boxes = points.map((point, at) => {
            const spot = camera.toScreen(point);
            const { side, up, down } = reach[at];
            return [spot.x - side, spot.y - up, spot.x + side, spot.y + down];
        });
        const edge = (at: number, pick: (...values: number[]) => number) =>
            pick(...boxes.map((box) => box[at]));
        expect(edge(0, Math.min)).toBeGreaterThanOrEqual(24);
        expect(edge(1, Math.min)).toBeGreaterThanOrEqual(60 + 24);
        expect(edge(2, Math.max)).toBeLessThanOrEqual(1000 - 300 - 24 + 0.01);
        expect(edge(3, Math.max)).toBeLessThanOrEqual(800 - 40 - 24 + 0.01);
        // It is as large as the room allows: the names reach both sides of it.
        expect(edge(2, Math.max) - edge(0, Math.min)).toBeGreaterThan(1000 - 300 - 48 - 1);
    });

    it("never lets the last dot leave the free part of the picture", () => {
        const camera = new GraphCamera();
        camera.width = 400;
        camera.height = 800;
        camera.frame = { top: 100, right: 0, bottom: 200, left: 0 };
        const points = [
            { x: 0, y: 0 },
            { x: 300, y: 0 },
        ];

        camera.pan(-5000, 9000);
        camera.keep(points);

        // The dot that is the least far away stands at the edge.
        const last = camera.toScreen(points[1]);
        expect(last.x).toBeCloseTo(24);
        expect(last.y).toBeCloseTo(800 - 200 - 24);
    });

    it("moves nothing while a dot is in view", () => {
        const camera = new GraphCamera();
        camera.width = 400;
        camera.height = 800;
        camera.pan(150, 90);
        camera.keep([
            { x: 0, y: 0 },
            { x: 9000, y: 0 },
        ]);
        expect([camera.x, camera.y]).toEqual([-150, -90]);
    });
});
