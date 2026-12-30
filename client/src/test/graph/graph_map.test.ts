import { describe, expect, it } from "vitest";
import type { GraphManager } from "../../js/app/graph/GraphManager";
import type { GraphMap } from "../../js/app/graph/GraphMap";
import { GraphWorld } from "./graph_world";

// A garden with two folders that have folders in them, and one with notes only.
function garden(): GraphWorld {
    const world = new GraphWorld();
    world.data = { nodes: [], edges: [] };
    world.add("Plants/Herbs/Mint", "Plants/Herbs/Thyme", "Plants/Trees/Pear", "Plants/Overview");
    world.add("Beds/North", "Beds/South", "Tools/Rake", "Welcome");
    world.link("Plants/Herbs/Mint", "Beds/North");
    world.link("Plants/Trees/Pear", "Beds/South");
    world.link("Plants/Herbs/Mint", "Plants/Herbs/Thyme");
    world.link("Welcome", "Plants/Overview");
    return world;
}

async function load(world: GraphWorld): Promise<GraphManager> {
    const manager = world.manager();
    await manager.load();
    return manager;
}

function overlaps(map: GraphMap): string[] {
    const inside = (folder: string) => map.open !== null && `${folder}/`.startsWith(map.open);
    const outer = map.nodes.filter((node) => node.island || !inside(node.folder));
    return outer.flatMap((a, at) =>
        outer.slice(at + 1).flatMap((b) => {
            const [p, q] = [map.position(a.path)!, map.position(b.path)!];
            const near = Math.hypot(p.x - q.x, p.y - q.y) < a.radius + b.radius;
            return near ? [`${a.path} and ${b.path}`] : [];
        }),
    );
}

describe("graph map", () => {
    it("shows each folder of the level as one island, with single notes beside it", async () => {
        const map = (await load(garden())).map("", null, null);
        const shown = map.nodes.map((node) => [node.path, node.title, node.island?.count]);
        expect(shown.sort()).toEqual([
            ["Beds/", "Beds", 2],
            ["Plants/", "Plants", 4],
            ["Tools/", "Tools", 1],
            ["Welcome.md", "Welcome", undefined],
        ]);
        expect([map.notes, map.links]).toEqual([8, 4]);
        expect(overlaps(map)).toEqual([]);
    });

    it("joins the links between two islands, and shows none inside a closed one", async () => {
        const map = (await load(garden())).map("", null, null);
        expect(map.lines.map(({ a, b, weight }) => [a, b, weight]).sort()).toEqual([
            ["Beds/", "Plants/", 2],
            ["Plants/", "Welcome.md", 1],
        ]);
    });

    it("shows all notes below an open island as dots inside it", async () => {
        const map = (await load(garden())).map("", "Plants/", null);
        const island = map.nodes.find((node) => node.path === "Plants/")!;
        expect(island.island).toEqual({ count: 4, open: true, deep: true });
        const center = map.position("Plants/")!;
        const dots = map.nodes.filter((node) => node.folder.startsWith("Plants") && !node.island);
        expect(dots).toHaveLength(4);
        for (const dot of dots) {
            const at = map.position(dot.path)!;
            const far = Math.hypot(at.x - center.x, at.y - center.y);
            expect(far + dot.radius).toBeLessThan(island.radius);
        }
        expect(map.lines).toContainEqual(
            expect.objectContaining({ a: "Beds/", b: "Plants/Herbs/Mint.md", weight: 1 }),
        );
        expect(overlaps(map)).toEqual([]);
    });

    it("goes inside a folder, and skips a level that holds one folder only", async () => {
        const world = garden();
        world.add("Archive/Old/2024/Plan", "Archive/Old/2025/Plan");
        const manager = await load(world);
        const inside = manager.map("Plants", null, null);
        expect(inside.nodes.map((node) => node.path).sort()).toEqual([
            "Plants/Herbs/",
            "Plants/Overview.md",
            "Plants/Trees/",
        ]);
        const skipped = manager.map("Archive", null, null);
        expect(skipped.level).toBe("Archive/Old");
        expect(manager.crumbs(skipped.level, "garden")).toEqual([
            { folder: "", name: "garden", shows: true },
            { folder: "Archive", name: "Archive", shows: false },
            { folder: "Archive/Old", name: "Old", shows: true },
        ]);
    });

    it("keeps the color of a folder for the notes inside it", async () => {
        const manager = await load(garden());
        const color = (map: GraphMap, path: string) =>
            map.nodes.find((node) => node.path === path)!.color;
        const outside = color(manager.map("", null, null), "Beds/");
        expect(color(manager.map("", "Beds/", null), "Beds/North.md")).toBe(outside);
        expect(color(manager.map("Beds", null, null), "Beds/North.md")).toBe(outside);
    });

    it("goes to the nearest folder that still has notes", async () => {
        const manager = await load(garden());
        expect(manager.map("Plants/Vines/Red", null, null).level).toBe("Plants");
        await manager.leaveOut("Plants");
        const map = manager.map("Plants", "Plants/Herbs/", null);
        expect([map.level, map.open]).toEqual(["", null]);
    });

    it("goes to the level of a note, or opens its own folder when that has no folders", async () => {
        const manager = await load(garden());
        expect(manager.where("Plants/Herbs/Mint.md")).toEqual({
            level: "Plants",
            open: "Plants/Herbs/",
            exact: true,
        });
        // Plants has folders in it, so a note directly in it shows on its level, not in a crowd.
        expect(manager.where("Plants/Overview.md")).toEqual({
            level: "Plants",
            open: null,
            exact: false,
        });
        expect(manager.where("Welcome.md")).toMatchObject({ level: "", open: null });
        expect(manager.where("Nothing.md")).toBeNull();
    });

    it("puts everything back where it was when an island closes", async () => {
        const manager = await load(garden());
        const first = manager.map("", null, null);
        const open = manager.map("", "Plants/", first);
        expect(open.position("Plants/")).toEqual(first.position("Plants/"));
        const closed = manager.map("", null, open);
        for (const node of first.nodes) {
            const [a, b] = [first.position(node.path)!, closed.position(node.path)!];
            expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.001);
        }
    });

    it("has no overlap after an island was moved while another was open", async () => {
        const manager = await load(garden());
        const open = manager.map("", "Plants/", null);
        const [center, ring] = [open.position("Plants/")!, open.nodes.find((n) => n.island?.open)!];
        const beds = open.nodes.find((node) => node.path === "Beds/")!;
        // Next to the open island, on a side where nothing else is.
        const reach = ring.radius + beds.radius + 5;
        const free = [...Array(24).keys()]
            .map((turn) => (turn * Math.PI) / 12)
            .map((turn) => ({
                x: center.x + reach * Math.cos(turn),
                y: center.y + reach * Math.sin(turn),
            }))
            .find((at) => {
                open.hold("Beds/", at);
                return overlaps(open).length === 0;
            });
        expect(free).toBeDefined();
        await manager.placeAll(open.places());
        expect(overlaps(manager.map("", null, null))).toEqual([]);
    });

    it("keeps the places of the map apart from those of the whole graph", async () => {
        const world = garden();
        const manager = await load(world);
        const map = manager.map("", null, null);
        map.hold("Welcome.md", { x: 900, y: 40 });
        await manager.placeAll(map.places());
        const saved = world.changes[0].placed.map((node) => node.path).sort();
        expect(saved).toEqual(["Beds/", "Plants/", "Tools/", "Welcome.md/"]);
        expect(manager.map("", null, null).position("Welcome.md")).toEqual({ x: 900, y: 40 });
        expect(manager.placed().has("Welcome.md")).toBe(false);
    });

    it("moves one dot alone and keeps it inside its island", async () => {
        const map = (await load(garden())).map("", "Beds/", null);
        const [center, dot] = [map.position("Beds/")!, map.position("Beds/South.md")!];
        map.hold("Beds/South.md", { x: center.x + 10, y: center.y - 5 });
        expect(map.position("Beds/South.md")).toEqual({ x: center.x + 10, y: center.y - 5 });
        expect(map.position("Beds/")).toEqual(center);
        expect(map.position("Beds/South.md")).not.toEqual(dot);

        const ring = map.nodes.find((node) => node.path === "Beds/")!;
        const note = map.nodes.find((node) => node.path === "Beds/South.md")!;
        map.hold("Beds/South.md", { x: center.x + 900, y: center.y });
        expect(map.position("Beds/South.md")!.x).toBeCloseTo(center.x + ring.radius - note.radius);
        expect(map.position("Beds/South.md")!.y).toBeCloseTo(center.y);
    });

    // Places with many digits, so that a sum there and back would show.
    const saved = [
        { path: "Beds/", x: 317.1234567890123, y: -11.000000000000123 },
        { path: "Plants/", x: 0.1, y: 0.7 },
        { path: "Tools/", x: -240.3333333333333, y: 199.9999999999999 },
        { path: "Welcome.md/", x: 12.000000000000007, y: 333.3 },
    ];

    it.each(["Plants/", "Beds/"])(
        "saves only the place of %s when it is moved while an island is open",
        async (moved) => {
            const world = garden();
            world.layout.placed = structuredClone(saved);
            const manager = await load(world);
            const map = manager.map("", "Plants/", null);
            map.hold(moved, { x: -500.5, y: 70.25 });
            await manager.placeAll(map.dropped(moved));
            expect(world.changes[0].placed.map((node) => node.path)).toEqual([moved]);
            const after = manager.placed();
            for (const { path, x, y } of saved.filter((node) => node.path !== moved)) {
                expect(after.get(path)).toEqual({ x, y });
            }
            const again = manager.map("", "Plants/", null);
            expect(again.position(moved)!.x).toBeCloseTo(-500.5);
            expect(again.position(moved)!.y).toBeCloseTo(70.25);
        },
    );

    it("saves the places that were never saved as they are with no island open", async () => {
        const world = garden();
        const manager = await load(world);
        const closed = manager.map("", null, null);
        const map = manager.map("", "Plants/", closed);
        map.hold("Plants/", { x: 700, y: 0 });
        await manager.placeAll(map.dropped("Plants/"));
        const after = manager.placed();
        for (const path of ["Beds/", "Tools/"]) {
            expect(after.get(path)).toEqual(closed.position(path));
        }
        expect(after.get("Plants/")).toEqual({ x: 700, y: 0 });
    });

    it("saves the place of a dot from the middle of its island, for that island only", async () => {
        const world = garden();
        const manager = await load(world);
        const map = manager.map("", "Plants/", null);
        const center = map.position("Plants/")!;
        const mint = "Plants/Herbs/Mint.md";
        map.hold(mint, { x: center.x + 12, y: center.y + 7 });
        await manager.placeAll(map.dropped(mint));
        expect(world.changes[0].placed).toEqual([{ path: `${mint}/1/`, x: 12, y: 7 }]);

        const again = manager.map("", "Plants/", null);
        const middle = again.position("Plants/")!;
        expect(again.position(mint)).toEqual({ x: middle.x + 12, y: middle.y + 7 });

        const deeper = manager.map("Plants", "Plants/Herbs/", null);
        const herbs = deeper.position("Plants/Herbs/")!;
        expect(deeper.position(mint)).not.toEqual({ x: herbs.x + 12, y: herbs.y + 7 });
        expect(manager.map("", null, null).savedDots()).toEqual([`${mint}/1/`]);
    });

    it("tells which islands have folders in them, after the skip", async () => {
        const world = garden();
        world.add("Books/Stories/Old/Fern", "Books/Stories/New/Moss", "Shed/Shelf/Box");
        const map = (await load(world)).map("", null, null);
        const deep = map.nodes.filter((node) => node.island).map((n) => [n.path, n.island!.deep]);
        expect(deep.sort()).toEqual([
            ["Beds/", false],
            ["Books/", true],
            ["Plants/", true],
            ["Shed/", false],
            ["Tools/", false],
        ]);
    });

    it("shows exactly a skipped folder that was asked for, also two in a row", async () => {
        const world = garden();
        world.add("Archive/Old/Paper/2024/Plan", "Archive/Old/Paper/2025/Plan");
        const manager = await load(world);
        const shown = (level: string) =>
            manager
                .map(level, null, null, true)
                .nodes.map((node) => node.path)
                .sort();
        expect(shown("Archive")).toEqual(["Archive/Old/"]);
        expect(shown("Archive/Old")).toEqual(["Archive/Old/Paper/"]);
        expect(shown("Archive/Old/Paper")).toEqual([
            "Archive/Old/Paper/2024/",
            "Archive/Old/Paper/2025/",
        ]);
    });

    it("stays on a skipped folder that was asked for when the graph changes", async () => {
        const world = garden();
        world.add("Archive/Old/Plan");
        const view = await world.view();
        view.showMap(null, "Archive", null, true);
        world.add("Archive/Old/Later");
        await view.manager.load();
        expect(view.shownPaths()).toEqual(["Archive/Old/"]);
    });

    it("gives up the places of the dots with a reset", async () => {
        const world = garden();
        world.layout.placed = [{ path: "Beds/North.md/1/", x: 10, y: 0 }];
        const view = await world.view();
        view.showMap(null, "", null);
        view.reset();
        expect(world.changes[0].released).toContain("Beds/North.md/1/");
    });

    it("shows a folder of the map as its level, or open in the level above it", async () => {
        const world = garden();
        world.add("Books/Stories/Old/Fern", "Books/Stories/Old/Moss");
        const manager = await load(world);
        const place = (folder: string) => manager.mapPlace(folder);
        expect(place("Plants")).toEqual({ level: "Plants", open: null, exact: false });
        expect(place("Plants/Herbs")).toEqual({
            level: "Plants",
            open: "Plants/Herbs/",
            exact: true,
        });
        expect(place("Beds")).toEqual({ level: "", open: "Beds/", exact: true });
        // Books and Books/Stories are skipped on the way down, so the island is that of Books.
        expect(place("Books/Stories/Old")).toEqual({ level: "", open: "Books/", exact: true });
    });

    it("shows a flat folder open when the whole repo is skipped to it", async () => {
        const world = new GraphWorld();
        world.data = { nodes: [], edges: [] };
        world.add("Attic/Chest/Key", "Attic/Chest/Rope");
        const manager = await load(world);
        expect(manager.mapPlace("Attic/Chest")).toEqual({
            level: "",
            open: "Attic/",
            exact: true,
        });
    });
});

// It measures time, so a normal run leaves it out.
describe.skipIf(!process.env.FOLIUM_SPEED)("graph map speed", () => {
    it("shows a folder with thousands of notes and a repo with no folders", async () => {
        const world = new GraphWorld();
        world.data = { nodes: [], edges: [] };
        world.add(...[...Array(3000).keys()].map((day) => `Day ${day}`));
        const manager = await load(world);
        const start = performance.now();
        const map = manager.map("", null, null);
        expect(performance.now() - start).toBeLessThan(1000);
        expect(map.nodes).toHaveLength(3000);
    });
});
