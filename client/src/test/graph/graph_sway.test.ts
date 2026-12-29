import { describe, expect, it } from "vitest";
import { GraphSway } from "../../js/app/graph/GraphSway";
import type { Point } from "../../js/app/graph/Point";
import type { SwayPlace } from "../../js/app/graph/SwayPlace";

// A bed with a link to a tool, and a loose seed, far enough apart that nothing touches.
const homes: Record<string, Point> = {
    bed: { x: 0, y: 0 },
    tool: { x: 200, y: 0 },
    seed: { x: 0, y: 300 },
};
const places = (): SwayPlace[] =>
    Object.entries(homes).map(([path, home]) => ({ path, radius: 10, home }));
const lines = [{ a: "bed", b: "tool", links: [] }];

function garden(): GraphSway {
    const sway = new GraphSway();
    sway.sync(places(), lines);
    return sway;
}

function run(sway: GraphSway, most: number): number {
    let ticks = 0;
    while (ticks < most && sway.tick()) ticks++;
    return ticks;
}

const away = (sway: GraphSway, path: string) => {
    const at = sway.position(path)!;
    return Math.hypot(at.x - homes[path].x, at.y - homes[path].y);
};

describe("graph sway", () => {
    it("has each note exactly at its home at rest, and draws nothing", () => {
        const sway = garden();

        expect(sway.isMoving()).toBe(false);
        expect(sway.tick()).toBe(false);
        for (const path of Object.keys(homes)) expect(sway.position(path)).toEqual(homes[path]);
    });

    it("lets a linked note follow a held one and leaves a loose one alone", () => {
        const sway = garden();

        sway.hold("bed", { x: -120, y: 0 });
        run(sway, 200);

        const followed = homes.tool.x - sway.position("tool")!.x;
        expect(followed).toBeGreaterThanOrEqual(6);
        expect(followed).toBeLessThanOrEqual(40);
        expect(away(sway, "seed")).toBeLessThan(1);
        expect(sway.position("bed")).toEqual({ x: -120, y: 0 });
        // A note that is held still does not keep the picture drawing.
        expect(sway.isMoving()).toBe(false);
    });

    it("pushes a note aside when the held one comes into it", () => {
        const sway = garden();

        sway.hold("bed", { x: 5, y: 298 });
        run(sway, 200);

        expect(away(sway, "seed")).toBeGreaterThan(5);
    });

    it("brings all notes home after a drop, calmly", () => {
        const sway = garden();
        sway.hold("bed", { x: -120, y: 0 });
        run(sway, 200);
        const moved = Object.fromEntries(
            Object.keys(homes).map((path) => [path, sway.position(path)!]),
        );

        sway.drop();
        let ticks = 0;
        let past = 0;
        while (ticks < 200 && sway.tick()) {
            ticks++;
            for (const [path, home] of Object.entries(homes)) {
                const [dx, dy] = [moved[path].x - home.x, moved[path].y - home.y];
                const length = Math.hypot(dx, dy);
                if (length < 1) continue;
                const at = sway.position(path)!;
                past = Math.max(past, -((at.x - home.x) * dx + (at.y - home.y) * dy) / length);
            }
        }

        expect(ticks).toBeLessThanOrEqual(90);
        expect(past).toBeLessThanOrEqual(3);
        for (const path of Object.keys(homes)) expect(sway.position(path)).toEqual(homes[path]);
    });

    it("keeps the held note and the swinging ones through a new read of the graph", () => {
        const sway = garden();
        sway.hold("bed", { x: -120, y: 0 });
        run(sway, 20);
        const tool = sway.position("tool")!;

        const hose: SwayPlace = { path: "hose", radius: 10, home: { x: 400, y: 400 } };
        sway.sync([...places(), hose], lines);

        expect(sway.position("bed")).toEqual({ x: -120, y: 0 });
        expect(sway.position("tool")).toEqual(tool);
        expect(sway.position("hose")).toEqual(hose.home);

        sway.drop();
        run(sway, 5);
        const swinging = sway.position("tool")!;
        sway.sync(places(), lines);
        expect(sway.position("tool")).toEqual(swinging);
        run(sway, 90);
        expect(sway.position("tool")).toEqual(homes.tool);
    });

    it("forgets a held note that the graph has no more", () => {
        const sway = garden();
        sway.hold("bed", { x: -120, y: 0 });
        run(sway, 20);

        sway.sync(
            places().filter((place) => place.path !== "bed"),
            [],
        );
        run(sway, 90);

        expect(sway.position("bed")).toBeNull();
        expect(sway.position("tool")).toEqual(homes.tool);
        expect(sway.isMoving()).toBe(false);
    });

    it("shows a note with a new home there at once", () => {
        const sway = garden();

        sway.sync(
            places().map((place) =>
                place.path === "seed" ? { ...place, home: { x: 50, y: 500 } } : place,
            ),
            lines,
        );

        expect(sway.position("seed")).toEqual({ x: 50, y: 500 });
        expect(sway.isMoving()).toBe(false);
    });

    it("moves the dots with their circle, and keeps them inside it", () => {
        const sway = new GraphSway();
        sway.sync(
            [
                { path: "shed/", radius: 100, home: { x: 0, y: 0 } },
                { path: "saw", radius: 10, home: { x: 30, y: 0 }, inside: "shed/" },
                { path: "rope", radius: 10, home: { x: 400, y: 0 } },
            ],
            [{ a: "rope", b: "saw", links: [] }],
        );

        sway.hold("shed/", { x: -50, y: 20 });
        expect(sway.position("saw")).toEqual({ x: -20, y: 20 });

        sway.hold("shed/", { x: 0, y: 0 });
        sway.hold("rope", { x: 2000, y: 0 });
        run(sway, 200);
        const saw = sway.position("saw")!;
        const shed = sway.position("shed/")!;
        expect(saw.x).toBeGreaterThan(30);
        expect(Math.hypot(saw.x - shed.x, saw.y - shed.y)).toBeLessThanOrEqual(90.01);
    });
});
