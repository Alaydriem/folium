import { get, writable } from "svelte/store";
import { describe, expect, it, vi } from "vitest";
import type { GraphData, GraphLayoutChange, Repo } from "../../js/bindings";
import { LookManager } from "../../js/app/LookManager";
import { AtlasManager } from "../../js/app/graph/AtlasManager";
import { AtlasView } from "../../js/app/graph/AtlasView";
import { GraphAtlas } from "../../js/app/graph/GraphAtlas";
import { FakeApi } from "../fake_api";

const repo = (id: string): Repo => ({
    id,
    name: id,
    root: `C:/made-up/${id}`,
    missing: false,
    settings: { color: "Green" } as Repo["settings"],
});

// Each notebook holds the same two linked notes, and one more for each of `extra`.
function graph(extra = 0): GraphData {
    const node = (path: string) => ({
        path: `${path}.md`,
        title: path.slice(path.lastIndexOf("/") + 1),
        folder: path.slice(0, Math.max(0, path.lastIndexOf("/"))),
        links: 0,
    });
    const names = ["Beds/North bed", "Tools/Rake"];
    for (let at = 0; at < extra; at++) names.push(`Beds/Bed ${at}`);
    return {
        nodes: names.map(node),
        edges: [{ a: "Beds/North bed.md", b: "Tools/Rake.md", links: [] }],
    };
}

function world(ids: string[], notes: (at: number) => number = () => 2) {
    const api = new FakeApi();
    const saved: { repo: string; change: GraphLayoutChange }[] = [];
    const graphs = vi.spyOn(api, "getGraph").mockImplementation(async () => graph());
    vi.spyOn(api, "getGraphLayout").mockImplementation(async () => ({
        placed: [],
        left_out: [],
        damaged_copy: null,
    }));
    vi.spyOn(api, "setGraphLayout").mockImplementation(async (id, change) => {
        saved.push({ repo: id, change });
    });
    vi.spyOn(api, "countNotes").mockImplementation(async (id) => notes(ids.indexOf(id)));
    const repos = writable(ids.map(repo));
    const looks = new LookManager(api, api.events, writable({}));
    const atlas = new GraphAtlas(api, api.events, looks, writable({}), {
        shown: repos,
        chosen: repos,
    });
    return { api, atlas, graphs, saved, repos };
}

const counted = (atlas: GraphAtlas, count: number) =>
    vi.waitFor(() => expect(Object.keys(get(atlas.counts))).toHaveLength(count));

const ids = (count: number) => Array.from({ length: count }, (_, at) => `n${at}`);

describe("graph atlas", () => {
    it("opens four notebooks and closes five", () => {
        expect(world(ids(4)).atlas.mode).toBe("open");
        expect(world(ids(5)).atlas.mode).toBe("closed");
    });

    it("reads only counts while the notebooks are closed", async () => {
        const { atlas, graphs, api } = world(ids(5), (at) => at + 1);
        await counted(atlas, 5);

        expect(get(atlas.counts).n4).toBe(5);
        expect(api.countNotes).toHaveBeenCalledTimes(5);
        expect(graphs).not.toHaveBeenCalled();

        atlas.enter("n2");
        atlas.manager("n2");
        await vi.waitFor(() => expect(graphs).toHaveBeenCalledWith("n2"));
        expect(graphs).toHaveBeenCalledTimes(1);
        expect(get(atlas.focused)).toBe("n2");

        atlas.leave();
        expect(get(atlas.focused)).toBeNull();
    });

    it("makes an island larger for more notes", async () => {
        const { atlas } = world(ids(5), (at) => 10 + 20 * at);
        await counted(atlas, 5);
        atlas.resize(1280);

        const radii = atlas.islands.map((island) => island.r);
        expect(atlas.islands.map((island) => island.count)).toEqual([10, 30, 50, 70, 90]);
        expect(radii).toEqual([...radii].sort((a, b) => a - b));
        expect(new Set(radii).size).toBeGreaterThan(3);
    });

    it.each([1280, 390])("keeps the islands apart at %i px", async (width) => {
        const { atlas } = world(ids(12), (at) => [43, 20, 88, 31, 54, 1][at % 6]);
        await counted(atlas, 12);
        atlas.resize(width);

        const islands = atlas.islands;
        expect(islands).toHaveLength(12);
        for (const [at, one] of islands.entries()) {
            expect(one.x - one.r).toBeGreaterThanOrEqual(0);
            expect(one.x + one.r).toBeLessThanOrEqual(width);
            for (const other of islands.slice(at + 1)) {
                const apart = Math.hypot(one.x - other.x, one.y - other.y);
                expect(apart).toBeGreaterThan(one.r + other.r);
            }
        }
    });
});

describe("graph atlas, what it keeps", () => {
    // Opens the graph of a notebook and waits for it.
    async function read(made: ReturnType<typeof world>, id: string): Promise<void> {
        const manager = made.atlas.manager(id);
        await vi.waitFor(() => expect(get(manager.loaded)).toBe(true));
    }

    // Tells a change of a notebook and gives the graphs that are read again.
    async function change(made: ReturnType<typeof world>, id: string): Promise<number> {
        made.graphs.mockClear();
        made.api.events.emitRepoChanged({ repo_id: id, paths: [], source: "Sync" });
        await new Promise((done) => setTimeout(done, 20));
        return made.graphs.mock.calls.length;
    }

    it("lets go of a graph when another notebook is opened", async () => {
        const made = world(ids(5));
        made.atlas.enter("n0");
        await read(made, "n0");
        made.atlas.enter("n1");

        expect(await change(made, "n0")).toBe(0);
    });

    it("lets go of the graph of a notebook that leaves the view", async () => {
        const made = world(ids(3));
        await read(made, "n0");
        await read(made, "n1");
        made.repos.set(ids(3).slice(1).map(repo));

        expect(await change(made, "n0")).toBe(0);
        expect(await change(made, "n1")).toBe(1);
    });

    it("ends a focus when the choice changes to one without it", async () => {
        const { atlas, repos } = world(ids(3));
        repos.set([repo("n0")]);
        atlas.enter("n2");
        repos.set([repo("n0")]);
        expect(get(atlas.focused)).toBe("n2");

        repos.set([repo("n1")]);
        expect(get(atlas.focused)).toBeNull();
    });
});

describe("open notebooks on one picture", () => {
    async function picture(steps: "map" | "all") {
        const made = world(["garden", "shed", "attic"]);
        const parts = ["garden", "shed", "attic"].map((id) => ({
            id,
            name: id,
            manager: made.atlas.manager(id),
        }));
        const source = new AtlasManager(parts);
        await vi.waitFor(() => expect(get(source.loaded)).toBe(true));
        const view = new AtlasView(source, steps);
        if (steps === "map") view.showMap(null, "", null);
        else view.focus(null, steps);
        return { ...made, view, source };
    }

    const of = (key: string) => key.split("\n")[0];

    it.each(["map", "all"] as const)("never joins two notebooks (%s)", async (steps) => {
        const { view } = await picture(steps);

        expect(new Set(view.nodes.map((node) => of(node.path)))).toEqual(
            new Set(["garden", "shed", "attic"]),
        );
        expect(view.lines).toHaveLength(3);
        for (const line of view.lines) expect(of(line.a)).toBe(of(line.b));
    });

    it.each(["map", "all"] as const)("keeps the notebooks apart (%s)", async (steps) => {
        const { view } = await picture(steps);

        const grounds = view.grounds;
        expect(grounds).toHaveLength(3);
        for (const node of view.nodes) {
            const ground = grounds.find((one) => one.id === of(node.path))!;
            const at = view.positionOf(node.path)!;
            const far = Math.hypot(at.x - ground.center.x, at.y - ground.center.y);
            expect(far).toBeLessThanOrEqual(ground.radius);
        }
        for (const [at, one] of grounds.entries()) {
            for (const other of grounds.slice(at + 1)) {
                const apart = Math.hypot(
                    one.center.x - other.center.x,
                    one.center.y - other.center.y,
                );
                expect(apart).toBeGreaterThan(one.radius + other.radius);
            }
        }
    });

    it("saves a moved place to the file of its own notebook", async () => {
        const { view, saved } = await picture("map");
        const key = "shed\nBeds/";
        const at = view.positionOf(key)!;
        const ground = view.grounds.find((one) => one.id === "shed")!;

        await view.place(key, at.x + 10, at.y + 5);

        expect(saved.map((one) => one.repo)).toEqual(["shed"]);
        expect(saved[0].change.placed.map((one) => one.path)).toContain("Beds/");
        expect(view.positionOf(key)!.x).toBeCloseTo(at.x + 10);
        // The circle of the notebook does not move with it.
        expect(view.grounds.find((one) => one.id === "shed")).toEqual(ground);
    });

    it("marks no note after its folder is left out", async () => {
        const { view, source } = await picture("map");
        const note = "shed\nBeds/North bed.md";
        view.showMap(note, "", "shed\nBeds/");
        expect(view.focused).toBe(note);

        await source.leaveOut("Beds", "shed\nBeds/");

        expect(view.focused).toBeNull();
    });

    it("does not count a picture of no notebook as failed", () => {
        expect(get(new AtlasManager([]).failed)).toBe(false);
    });

    it("opens a folder in the one notebook that it is in", async () => {
        const { view } = await picture("map");

        view.showMap(null, "", "shed\nBeds/");

        const notes = view.nodes.filter((node) => node.title === "North bed");
        expect(notes.map((node) => of(node.path))).toEqual(["shed"]);
    });

    it("resets all notebooks that show, and gives each place back to its own", async () => {
        const { view, saved, source, atlas } = await picture("map");
        const hidden = atlas.manager("barn");
        await vi.waitFor(() => expect(get(hidden.loaded)).toBe(true));
        await hidden.place("Beds/North bed.md", 70, 70);
        for (const id of ["shed", "garden"]) {
            const at = view.positionOf(`${id}\nBeds/`)!;
            await view.place(`${id}\nBeds/`, at.x + 30, at.y + 20);
        }
        const before = new Map(source.placed());
        saved.length = 0;

        const taken = view.reset();

        expect(source.placed().size).toBe(0);
        expect(new Set(saved.map((one) => one.repo))).toEqual(new Set(["shed", "garden"]));
        expect(new Set(taken.map((one) => of(one.path)))).toEqual(new Set(["shed", "garden"]));
        expect(hidden.placed().size).toBe(1);
        saved.length = 0;

        view.restore(taken);

        expect(source.placed()).toEqual(before);
        expect(saved.map((one) => one.repo).sort()).toEqual(["garden", "shed"]);
        for (const { repo, change } of saved) {
            expect(change.placed.map((one) => one.path)).toContain("Beds/");
            for (const one of change.placed) expect(one.path).not.toContain(repo);
        }
    });
});
