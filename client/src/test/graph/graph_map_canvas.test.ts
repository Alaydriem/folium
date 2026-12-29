import { afterEach, describe, expect, it } from "vitest";
import { GraphCanvas } from "../../js/app/graph/GraphCanvas";
import type { Point } from "../../js/app/graph/Point";
import { GraphWorld } from "./graph_world";

let canvas: GraphCanvas | undefined;

// The map of a small world at life size, with (0, 0) of the map at (400, 300) of the canvas.
async function show(open: string | null = null) {
    const world = new GraphWorld();
    world.layout.placed = [
        { path: "Garden/", x: -200, y: 0 },
        { path: "Kitchen/", x: 200, y: 0 },
        { path: "Loose.md/", x: 0, y: 200 },
    ];
    const view = await world.view();
    view.showMap(null, "", open);
    const element = document.createElement("canvas");
    Object.defineProperty(element, "clientWidth", { value: 800 });
    Object.defineProperty(element, "clientHeight", { value: 600 });
    const asked: string[] = [];
    canvas = new GraphCanvas(element, view, {
        open: (path) => {
            asked.push(`open ${path}`);
            if (path.endsWith("/")) view.showMap(null, "", path);
        },
        ask: (path) => asked.push(`ask ${path}`),
        pick: (line) => asked.push(line ? "pick" : "clear"),
        menu: () => {},
        link: () => {},
    });
    canvas.camera.width = 800;
    canvas.camera.height = 600;
    const at = (type: string, { x, y }: Point) =>
        element.dispatchEvent(
            new MouseEvent(type, { clientX: x + 400, clientY: y + 300, button: 0 }),
        );
    const click = (point: Point) => {
        at("pointerdown", point);
        at("pointerup", point);
    };
    return { world, view, element, asked, at, click };
}

describe("graph map under the pointer", () => {
    afterEach(() => canvas?.destroy());

    it("opens an island with a click", async () => {
        const { asked, click, view } = await show();
        click({ x: -200, y: 0 });
        expect(asked).toEqual(["open Garden/"]);
        expect(view.shownPaths()).toContain("Garden/Beds.md");
    });

    it("does nothing with the second click of a double click", async () => {
        const { asked, click, at } = await show();
        click({ x: -200, y: 0 });
        click({ x: -200, y: 0 });
        at("dblclick", { x: -200, y: 0 });
        expect(asked).toEqual(["open Garden/"]);
    });

    it("drags one dot, and saves its place only", async () => {
        const { world, view, at } = await show("Garden/");
        const dot = view.positionOf("Garden/Tools.md")!;
        at("pointerdown", dot);
        at("pointermove", { x: -190, y: 10 });
        at("pointerup", { x: -190, y: 10 });
        await Promise.resolve();
        expect(world.changes[0].placed).toEqual([{ path: "Garden/Tools.md/1/", x: 10, y: 10 }]);
        expect(view.positionOf("Garden/")).toEqual({ x: -200, y: 0 });
    });

    it("drags an open island by its name", async () => {
        const { world, view, at } = await show("Garden/");
        const y = -view.node("Garden/")!.radius - 5;
        at("pointerdown", { x: -200, y });
        at("pointermove", { x: -200, y: y - 30 });
        at("pointerup", { x: -200, y: y - 30 });
        await Promise.resolve();
        expect(view.positionOf("Garden/")).toEqual({ x: -200, y: -30 });
        expect(world.changes[0].placed).toEqual([{ path: "Garden/", x: -200, y: -30 }]);
        expect(canvas!.camera.x).toBe(0);
    });

    it("asks for a name with a click on the +, with no tooltip over it", async () => {
        const { element, view, asked, at, click } = await show("Garden/");
        const dot = view.positionOf("Garden/Beds.md")!;
        const radius = view.node("Garden/Beds.md")!.radius;
        const plus = { x: dot.x + radius + 9, y: dot.y - radius - 9 };
        at("pointermove", dot);
        expect(element.title).toBe("");
        at("pointermove", plus);
        expect(element.title).toBe("");
        expect(element.style.cursor).toBe("pointer");
        click(plus);
        expect(asked).toEqual(["ask Garden/Beds.md"]);
        at("pointermove", { x: 350, y: 250 });
        expect(element.title).toBe("");
    });

    it("asks nothing when the pointer moved from the +", async () => {
        const { view, asked, at } = await show("Garden/");
        const dot = view.positionOf("Garden/Beds.md")!;
        const radius = view.node("Garden/Beds.md")!.radius;
        const plus = { x: dot.x + radius + 9, y: dot.y - radius - 9 };
        at("pointermove", dot);
        at("pointerdown", plus);
        at("pointermove", { x: plus.x + 40, y: plus.y });
        at("pointermove", plus);
        at("pointerup", plus);
        expect(asked).toEqual([]);
    });

    it("finds a note of the open island before the island", async () => {
        const { view } = await show("Garden/");
        const note = view.positionOf("Garden/Tools.md")!;
        expect(view.hit(note.x, note.y)).toEqual({ kind: "node", path: "Garden/Tools.md" });
        const island = view.node("Garden/")!;
        const [x, y] = [-200, -island.radius + 4];
        expect(view.hit(x, y)).toEqual({ kind: "node", path: "Garden/" });
    });

    it("saves the places when an island is dragged, also when it is held at its edge", async () => {
        const { world, asked, at } = await show();
        at("pointerdown", { x: 220, y: 10 });
        at("pointermove", { x: 260, y: 60 });
        at("pointerup", { x: 270, y: 60 });
        await Promise.resolve();
        expect(asked).toEqual([]);
        expect(world.changes).toHaveLength(1);
        expect(world.changes[0].placed).toEqual([{ path: "Kitchen/", x: 250, y: 50 }]);
    });

    it("moves the picture, not the island, on the ground of an open island", async () => {
        const { world, view, at } = await show("Garden/");
        const y = -view.node("Garden/")!.radius + 20;
        at("pointerdown", { x: -200, y });
        at("pointermove", { x: -150, y });
        at("pointerup", { x: -150, y });
        expect(world.changes).toEqual([]);
        expect(canvas!.camera.x).toBe(-50);
    });

    it("gives up the places of the map with a reset", async () => {
        const { world, view } = await show();
        view.reset();
        expect(world.changes[0].released.sort()).toEqual(["Garden/", "Kitchen/", "Loose.md/"]);
        expect(view.positionOf("Garden/")).not.toEqual({ x: -200, y: 0 });
    });
});
