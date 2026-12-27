import { describe, expect, it } from "vitest";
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
