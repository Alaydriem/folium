import { describe, expect, it } from "vitest";
import type { GraphView } from "../../js/app/graph/GraphView";
import type { Point } from "../../js/app/graph/Point";
import { GraphWorld } from "./graph_world";

const paths = (names: string[]) => names.map((name) => `${name}.md`).sort();

describe("graph view", () => {
    it("shows the notes within the steps of one note", async () => {
        const view = await new GraphWorld().view();

        view.focus("Garden/Beds.md", 1);
        expect(view.shownPaths()).toEqual(paths(["Garden/Beds", "Garden/Tools"]));

        view.focus("Garden/Beds.md", 2);
        expect(view.shownPaths()).toEqual(paths(["Garden/Beds", "Garden/Tools", "Kitchen/Bread"]));

        view.focus("Garden/Beds.md", "all");
        expect(view.shownPaths()).toHaveLength(4);
    });

    it("hides notes with no links and counts them", async () => {
        const view = await new GraphWorld().view();

        expect(view.shownPaths()).not.toContain("Loose.md");
        expect(view.manager.summary().unlinked).toBe(1);

        view.manager.showUnlinked(true);
        expect(view.shownPaths()).toContain("Loose.md");
    });

    it("leaves a folder out with its lines and sends only that change", async () => {
        const world = new GraphWorld();
        const view = await world.view();

        await view.manager.leaveOut("Kitchen");

        expect(view.shownPaths()).toEqual(paths(["Garden/Beds", "Garden/Tools"]));
        expect(view.shownLines()).toEqual([["Garden/Beds.md", "Garden/Tools.md"]]);
        expect(world.changes).toEqual([
            { placed: [], released: [], left_out: ["Kitchen"], shown: [] },
        ]);
    });

    it("keeps the color of each folder when another folder is left out", async () => {
        const view = await new GraphWorld().view();
        const before = view.node("Kitchen/Soup.md")?.color;

        await view.manager.leaveOut("Garden");

        expect(view.node("Kitchen/Soup.md")?.color).toBe(before);
        expect(view.manager.summary().folders.map((row) => row.folder)).toEqual(["Kitchen", ""]);
    });

    it("draws one line for each linked pair and no other", async () => {
        const view = await new GraphWorld().view();

        expect(view.shownLines()).toHaveLength(3);
    });

    it("gives the same layout for the same notes", async () => {
        const first = await new GraphWorld().view();
        const second = await new GraphWorld().view();
        first.settle();
        second.settle();

        expect(second.positionOf("Kitchen/Soup.md")).toEqual(first.positionOf("Kitchen/Soup.md"));
    });

    it("keeps a placed note where it is when new notes arrive", async () => {
        const world = new GraphWorld();
        const view = await world.view();
        view.settle();

        await view.place("Garden/Beds.md", 400, -250);
        expect(world.changes).toEqual([
            {
                placed: [{ path: "Garden/Beds.md", x: 400, y: -250 }],
                released: [],
                left_out: [],
                shown: [],
            },
        ]);
        world.layout.placed = [{ path: "Garden/Beds.md", x: 400, y: -250 }];
        world.add("Garden/Seeds");
        world.link("Garden/Seeds", "Garden/Beds");
        await view.manager.load();
        view.settle();

        expect(view.positionOf("Garden/Beds.md")).toEqual({ x: 400, y: -250 });
        expect(view.shownPaths()).toContain("Garden/Seeds.md");
    });

    it("puts a held note back and lets it move, with no place saved", async () => {
        const world = new GraphWorld();
        const view = await world.view();
        view.settle();
        const before = view.positionOf("Garden/Beds.md")!;
        const { x, y } = before;

        view.hold("Garden/Beds.md", x + 300, y);
        view.putBack("Garden/Beds.md", { x, y });
        expect(view.positionOf("Garden/Beds.md")).toEqual({ x, y });
        expect(world.changes).toEqual([]);
        view.settle();
        // A note that was not placed is free again, so the layout can move it.
        view.hold("Garden/Tools.md", x, y);
        for (let step = 0; step < 50; step++) view.tick();
        expect(view.positionOf("Garden/Beds.md")).not.toEqual({ x, y });
    });

    it("lets a placed note move again", async () => {
        const world = new GraphWorld();
        world.layout.placed = [{ path: "Garden/Beds.md", x: 900, y: 900 }];
        const view = await world.view();
        view.settle();
        expect(view.positionOf("Garden/Beds.md")).toEqual({ x: 900, y: 900 });

        await view.release("Garden/Beds.md");
        view.settle();

        expect(view.positionOf("Garden/Beds.md")).not.toEqual({ x: 900, y: 900 });
        expect(world.changes).toEqual([
            { placed: [], released: ["Garden/Beds.md"], left_out: [], shown: [] },
        ]);
    });

    it("moves the notes near a held one and leaves a far one almost where it is", async () => {
        const view = await new GraphWorld().view();
        view.settle();
        const at = (path: string) => ({ ...view.positionOf(path)! });
        const [held, far] = [at("Garden/Beds.md"), at("Kitchen/Soup.md")];

        for (let step = 1; step <= 60; step++) {
            view.hold("Garden/Beds.md", held.x - step, held.y);
            view.tick();
        }

        const now = at("Kitchen/Soup.md");
        expect(Math.hypot(now.x - far.x, now.y - far.y)).toBeLessThan(15);
    });
});

describe("graph view with the circle of its notebook", () => {
    it.each(["map", "all"] as const)("keeps a dragged note in the circle (%s)", async (steps) => {
        const world = new GraphWorld();
        const view = await world.view();
        view.framed = "sample";
        if (steps === "map") view.showMap(null, "", null);
        else view.focus(null, steps);
        const [ground] = view.grounds!;
        const { path } = view.nodes[0];

        await view.place(path, ground.center.x + 10 * ground.radius, ground.center.y);

        const at = view.positionOf(path)!;
        expect(Math.hypot(at.x - ground.center.x, at.y - ground.center.y)).toBeLessThanOrEqual(
            ground.radius,
        );
    });
});

describe("graph view that gives way", () => {
    const run = (view: GraphView) => {
        for (let step = 0; step < 200 && view.tick(); step++);
    };
    const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
    // On this map the two folder circles have a line, and the loose note has none.
    const at = (view: GraphView, path: string) => ({ ...view.positionOf(path)! });

    async function map(placed = false) {
        const world = new GraphWorld();
        if (placed) {
            world.layout.placed = [
                { path: "Garden/", x: -200, y: 0 },
                { path: "Kitchen/", x: 200, y: 0 },
                { path: "Loose.md/", x: 0, y: 300 },
            ];
        }
        const view = await world.view();
        view.showMap(null, "", null);
        return { world, view };
    }

    it("lets a linked circle of the map follow, and saves only the dropped one", async () => {
        const { world, view } = await map(true);

        view.hold("Garden/", -320, 0);
        run(view);
        expect(at(view, "Kitchen/").x).toBeLessThan(194);
        await view.place("Garden/", -320, 0);

        expect(world.changes[0].placed).toEqual([{ path: "Garden/", x: -320, y: 0 }]);
        run(view);
        expect(at(view, "Kitchen/")).toEqual({ x: 200, y: 0 });
        expect(at(view, "Garden/")).toEqual({ x: -320, y: 0 });
        expect(world.changes).toHaveLength(1);
    });

    it("saves the first places as they were, not as the notes swung", async () => {
        const { world, view } = await map();
        const home = at(view, "Kitchen/");
        const held = at(view, "Garden/");
        const x = held.x + (held.x > home.x ? 150 : -150);

        view.hold("Garden/", x, held.y);
        run(view);
        expect(far(at(view, "Kitchen/"), home)).toBeGreaterThan(3);
        await view.place("Garden/", x, held.y);

        const saved = world.changes[0].placed;
        expect(saved.find((one) => one.path === "Kitchen/")).toEqual({ path: "Kitchen/", ...home });
        expect(saved.find((one) => one.path === "Garden/")).toEqual({
            path: "Garden/",
            x,
            y: held.y,
        });
    });

    it("brings a held note home when it is put back, and saves nothing", async () => {
        const { world, view } = await map(true);

        view.hold("Garden/", -320, 0);
        run(view);
        view.putBack("Garden/", { x: -200, y: 0 });

        expect(at(view, "Garden/")).toEqual({ x: -200, y: 0 });
        run(view);
        expect(at(view, "Kitchen/")).toEqual({ x: 200, y: 0 });
        expect(view.isMoving()).toBe(false);
        expect(world.changes).toEqual([]);
    });

    it("moves the near notes of a ring too, and saves nothing", async () => {
        const world = new GraphWorld();
        const view = await world.view();
        view.focus("Garden/Tools.md", 1);
        const home = at(view, "Garden/Beds.md");
        const middle = at(view, "Garden/Tools.md");
        const x = middle.x + 2 * (middle.x - home.x);
        const y = middle.y + 2 * (middle.y - home.y);

        view.hold("Garden/Tools.md", x, y);
        run(view);
        expect(far(at(view, "Garden/Beds.md"), home)).toBeGreaterThan(3);
        await view.place("Garden/Tools.md", x, y);
        run(view);

        expect(at(view, "Garden/Beds.md")).toEqual(home);
        expect(at(view, "Garden/Tools.md")).toEqual({ x, y });
        expect(world.changes).toEqual([]);
    });

    it("keeps the held note through a sync, and saves it only at the drop", async () => {
        const { world, view } = await map(true);
        view.framed = "sample";
        view.grounds;
        view.hold("Garden/", -220, 40);
        const held = at(view, "Garden/");
        for (let step = 0; step < 5; step++) view.tick();

        world.add("Attic/Chest");
        await view.manager.load();
        view.grounds;

        expect(at(view, "Garden/")).toEqual(held);
        expect(view.isMoving()).toBe(true);
        expect(world.changes).toEqual([]);
        await view.place("Garden/", -230, 40);
        const saved = world.changes[0].placed;
        expect(saved.map((one) => one.path).sort()).toEqual(["Attic/", "Garden/"]);
    });

    it("swings on through a sync after the drop, and saves no more", async () => {
        const { world, view } = await map(true);
        view.hold("Garden/", -320, 0);
        run(view);
        await view.place("Garden/", -320, 0);
        world.layout.placed[0] = { path: "Garden/", x: -320, y: 0 };
        view.tick();
        const swinging = at(view, "Kitchen/");

        await view.manager.load();

        expect(at(view, "Kitchen/")).toEqual(swinging);
        expect(view.isMoving()).toBe(true);
        run(view);
        expect(at(view, "Kitchen/")).toEqual({ x: 200, y: 0 });
        expect(world.changes).toHaveLength(1);
    });

    it("saves nothing for a held note that a sync took away", async () => {
        const { world, view } = await map(true);
        view.hold("Loose.md", 40, 320);

        world.data.nodes = world.data.nodes.filter((node) => node.path !== "Loose.md");
        await view.manager.load();
        await view.place("Loose.md", 40, 320);

        expect(world.changes).toEqual([]);
    });

    it("shows an opened circle and a new ring at once", async () => {
        const { view } = await map(true);
        view.hold("Garden/", -320, 0);
        run(view);

        view.showMap(null, "", "Kitchen/");
        expect(view.isMoving()).toBe(false);

        view.focus("Garden/Tools.md", 1);
        view.hold("Garden/Tools.md", 300, 0);
        view.focus("Kitchen/Bread.md", 1);
        expect(view.isMoving()).toBe(false);
        expect(at(view, "Kitchen/Bread.md")).toEqual({ x: 0, y: 0 });
    });

    it("saves a dot of an open circle where it shows", async () => {
        const { world, view } = await map(true);
        view.showMap(null, "", "Kitchen/");
        const middle = at(view, "Kitchen/");

        await view.place("Kitchen/Soup.md", middle.x + 8, middle.y + 6);

        expect(world.changes[0].placed).toEqual([{ path: "Kitchen/Soup.md/1/", x: 8, y: 6 }]);
        expect(at(view, "Kitchen/Soup.md")).toEqual({ x: middle.x + 8, y: middle.y + 6 });
    });

    it("keeps a swinging note inside the circle of its notebook", async () => {
        const { view } = await map(true);
        view.framed = "sample";
        const [ground] = view.grounds!;

        view.hold("Garden/", ground.center.x + 10 * ground.radius, ground.center.y);
        run(view);

        for (const node of view.nodes) {
            const spot = view.positionOf(node.path)!;
            const out = far(spot, ground.center) + node.radius;
            expect(out).toBeLessThanOrEqual(ground.radius + 0.01);
        }
    });
});

describe("graph view, reset layout", () => {
    const beds = "Garden/Beds.md";
    const dragged = { x: 400, y: -250 };

    it("lets a dragged note of All notes go and puts it back with the same place", async () => {
        const world = new GraphWorld();
        const view = await world.view();
        const free = view.positionOf(beds)!;
        await view.place(beds, dragged.x, dragged.y);

        const taken = view.reset();

        expect(taken).toEqual([{ path: beds, ...dragged }]);
        expect(view.positionOf(beds)!.x).toBeCloseTo(free.x, -1);
        expect(view.positionOf(beds)!.y).toBeCloseTo(free.y, -1);
        expect(view.manager.placed().size).toBe(0);
        expect(world.changes.at(-1)!.released).toEqual([beds]);

        view.restore(taken);

        expect(view.positionOf(beds)).toEqual(dragged);
        expect(world.changes.at(-1)!.placed).toEqual(taken);
    });

    it("keeps the places of the map when All notes are reset", async () => {
        const world = new GraphWorld();
        world.layout.placed = [
            { path: "Garden/", x: -200, y: 0 },
            { path: "Loose.md/", x: 0, y: 200 },
            { path: "Garden/Beds.md/1/", x: 10, y: 0 },
            { path: beds, ...dragged },
        ];
        const view = await world.view();

        expect(view.reset().map((one) => one.path)).toEqual([beds]);
        expect([...view.manager.placed().keys()].sort()).toEqual([
            "Garden/",
            "Garden/Beds.md/1/",
            "Loose.md/",
        ]);
    });

    it("keeps the places of the notes that All notes leave out of the picture", async () => {
        const world = new GraphWorld();
        world.layout.placed = [
            { path: beds, ...dragged },
            { path: "Kitchen/Soup.md", x: 90, y: 90 },
            { path: "Loose.md", x: -90, y: 90 },
        ];
        const view = await world.view();
        await view.manager.leaveOut("Kitchen");

        expect(view.reset().map((one) => one.path)).toEqual([beds]);
        expect([...view.manager.placed().keys()].sort()).toEqual(["Kitchen/Soup.md", "Loose.md"]);
    });

    it("lets a circle and a note inside it go in the map, and puts them back", async () => {
        const world = new GraphWorld();
        world.layout.placed = [{ path: beds, ...dragged }];
        const view = await world.view();
        view.showMap(null, "", "Garden/");
        const circle = view.positionOf("Garden/")!;
        const inside = view.positionOf(beds)!;
        await view.place("Garden/", circle.x + 300, circle.y + 200);
        const moved = view.positionOf("Garden/")!;
        await view.place(beds, moved.x + 10, moved.y + 5);

        const taken = view.reset();

        expect(taken.map((one) => one.path)).toContain("Garden/");
        expect(taken.map((one) => one.path)).toContain(`${beds}/1/`);
        // The place that All notes use stays.
        expect([...view.manager.placed().keys()]).toEqual([beds]);
        view.showMap(null, "", "Garden/");
        while (view.tick());
        expect(view.positionOf("Garden/")!.x).toBeCloseTo(circle.x, -1);
        expect(view.positionOf(beds)!.x).toBeCloseTo(inside.x, -1);

        view.restore(taken);
        while (view.tick());

        expect(view.positionOf("Garden/")!.x).toBeCloseTo(moved.x, -1);
        expect(view.positionOf(beds)!.x).toBeCloseTo(moved.x + 10, -1);
        expect(view.positionOf(beds)!.y).toBeCloseTo(moved.y + 5, -1);
    });

    it("gives back only what it took when a sync brought places meanwhile", async () => {
        const world = new GraphWorld();
        world.layout.placed = [{ path: beds, ...dragged }];
        const view = await world.view();
        const taken = view.reset();
        world.layout.placed = [{ path: "Kitchen/Soup.md", x: 90, y: 90 }];
        await view.manager.load();

        view.restore(taken);

        expect(world.changes.at(-1)!.placed).toEqual(taken);
        expect(view.manager.placed().get("Kitchen/Soup.md")).toEqual({ x: 90, y: 90 });
        expect(view.manager.placed().get(beds)).toEqual(dragged);
    });

    it("takes nothing and saves nothing when no note was placed", async () => {
        const world = new GraphWorld();
        const view = await world.view();

        expect(view.reset()).toEqual([]);
        view.showMap(null, "", null);
        expect(view.reset()).toEqual([]);
        expect(world.changes).toEqual([]);
    });

    it("puts a moved note of the steps back, and keeps the places of All notes", async () => {
        const world = new GraphWorld();
        world.layout.placed = [{ path: beds, ...dragged }];
        const view = await world.view();
        view.focus(beds, 1);
        const tools = view.positionOf("Garden/Tools.md")!;
        await view.place("Garden/Tools.md", tools.x + 80, tools.y + 80);

        expect(view.reset()).toEqual([]);

        expect(view.positionOf("Garden/Tools.md")).toEqual(tools);
        expect(view.manager.placed().get(beds)).toEqual(dragged);
        expect(world.changes).toEqual([]);
    });
});
