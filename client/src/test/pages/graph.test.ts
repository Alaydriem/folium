import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PhoneBar from "../../components/phone/PhoneBar.svelte";
import { PhoneShell } from "../../components/phone/PhoneShell";
import GraphScreen from "../../components/screens/GraphScreen.svelte";
import { AtlasView } from "../../js/app/graph/AtlasView";
import { GraphCanvas } from "../../js/app/graph/GraphCanvas";
import { GraphView } from "../../js/app/graph/GraphView";
import { MapRequests } from "../../js/app/graph/MapRequests";
import { Menu } from "../../js/app/overlay/Menu";
import { World } from "../shell/world";
import Harness from "./Harness.svelte";

let page: ReturnType<typeof render>;

// The layout of a phone, as narrow as one.
function narrow(world: World): PhoneShell {
    const phone = new PhoneShell(world.services);
    phone.narrow = true;
    return phone;
}

function open(
    extra: string[] = [],
    small = false,
    path?: string,
    links: [string, string][] = [],
    placed: { path: string; x: number; y: number }[] = [],
) {
    const world = new World();
    const node = (path: string, title: string) => ({
        path,
        title,
        folder: path.slice(0, Math.max(0, path.lastIndexOf("/"))),
        links: 0,
    });
    vi.spyOn(world.api, "getGraph").mockResolvedValue({
        nodes: [
            node("Beds/North bed.md", "North bed"),
            node("Tools/Water/Barrel.md", "Barrel"),
            node("Tools/Rake.md", "Rake"),
            ...extra.map((path) => node(`${path}.md`, path.slice(path.lastIndexOf("/") + 1))),
        ],
        edges: [
            ...links.map(([a, b]) => ({ a: `${a}.md`, b: `${b}.md`, links: [] })),
            {
                a: "Beds/North bed.md",
                b: "Tools/Water/Barrel.md",
                links: [
                    {
                        from_path: "Tools/Water/Barrel.md",
                        to_path: "Beds/North bed.md",
                        raw: "[[North bed]]",
                        start: 0,
                        end: 13,
                        sentence: "Water the [[North bed]].",
                        choices: [],
                    },
                ],
            },
        ],
    });
    vi.spyOn(world.api, "getGraphLayout").mockResolvedValue({
        placed,
        left_out: [],
        damaged_copy: null,
    });
    vi.spyOn(world.api, "openDocument").mockResolvedValue({
        text: "# North bed\n\nThe **north** bed by [[Tools/Water/Barrel]] dries first.\n",
    } as never);
    // The search reads the files of the repo, not the graph.
    for (const name of ["Beds/North bed", "Tools/Water/Barrel", "Tools/Rake", ...extra]) {
        world.api.changeOnDisk("sample", `${name}.md`, "");
    }
    const phone = small ? narrow(world) : undefined;
    page = render(Harness, {
        props: {
            services: world.services,
            screen: GraphScreen,
            props: { repoId: "sample", active: true, path },
            phone,
        },
    });
    return Object.assign(world, { phone: phone! });
}

// One finger on the picture and off again, with this under it.
function touch(under: string | null, x = 0, y = 0): void {
    vi.spyOn(GraphView.prototype, "hit").mockReturnValue(
        under === null ? null : { kind: "node", path: under },
    );
    const canvas = document.querySelector("canvas")!;
    for (const type of ["pointerdown", "pointerup"]) {
        const event = new MouseEvent(type, { clientX: x, clientY: y, button: 0 });
        Object.defineProperties(event, {
            pointerId: { value: 1 },
            pointerType: { value: "touch" },
        });
        canvas.dispatchEvent(event);
    }
}

async function find(name: string): Promise<void> {
    await fireEvent.click(screen.getByRole("button", { name: "Find a note" }));
    const box = screen.getByRole("searchbox", { name: "Find a note" });
    await fireEvent.input(box, { target: { value: name } });
    await vi.waitFor(() => expect(document.querySelector(".find .match")).not.toBeNull());
    await fireEvent.keyDown(box, { key: "Enter" });
}

const offered = () =>
    Array.from(document.querySelectorAll(".find .match"), (match) => match.textContent?.trim());

describe("graph page", () => {
    beforeEach(() => World.clear());

    // The notes and islands of the picture, from the list for the keyboard.
    const shown = () =>
        [...document.querySelectorAll("nav[aria-label='Notes and their links'] .note")]
            .map((note) => note.textContent?.trim())
            .sort();
    const island = (name: string) => screen.findAllByRole("button", { name });

    const path = () => screen.getByRole("navigation", { name: "Folder of the map" });
    const up = () => [...path().querySelectorAll("button.up")].map((one) => one.textContent);

    it("goes inside a folder with folders in it, and opens one with notes only", async () => {
        open();
        await island("Tools");
        expect(shown()).toEqual(["Beds", "Tools"]);
        expect(screen.getByText("3 notes, 1 link")).toBeInTheDocument();
        await fireEvent.click((await island("Beds"))[0]);
        await vi.waitFor(() => expect(shown()).toEqual(["Beds", "North bed", "Tools"]));
        await fireEvent.click((await island("Beds"))[0]);
        await vi.waitFor(() => expect(shown()).toEqual(["Beds", "Tools"]));
        await fireEvent.click((await island("Tools"))[0]);
        await vi.waitFor(() => expect(shown()).toEqual(["Rake", "Water"]));
        expect(path()).toHaveTextContent(/\/\s*Tools$/);
        await fireEvent.click(path().querySelector("button")!);
        await vi.waitFor(() => expect(shown()).toEqual(["Beds", "Tools"]));
    });

    it("goes inside each folder with one tap on a phone, and back one level", async () => {
        const world = open([], true);
        await fireEvent.click((await island("Beds"))[0]);
        await vi.waitFor(() => expect(shown()).toEqual(["North bed"]));
        expect(screen.queryByRole("button", { name: "Go inside Beds" })).toBeNull();
        expect(await world.phone.back()).toBe(true);
        await vi.waitFor(() => expect(shown()).toEqual(["Beds", "Tools"]));
        await fireEvent.click((await island("Tools"))[0]);
        await vi.waitFor(() => expect(shown()).toEqual(["Rake", "Water"]));
        await fireEvent.click((await island("Water"))[0]);
        await vi.waitFor(() => expect(shown()).toEqual(["Barrel"]));
        await world.phone.back();
        await vi.waitFor(() => expect(shown()).toEqual(["Rake", "Water"]));
        await world.phone.back();
        await vi.waitFor(() => expect(shown()).toEqual(["Beds", "Tools"]));
    });

    it("opens a note with no links with one tap on the picture of a phone", async () => {
        const world = open([], true);
        const opened = vi.spyOn(world.services.tabs, "open");
        await fireEvent.click((await island("Tools"))[0]);
        await vi.waitFor(() => expect(shown()).toContain("Rake"));
        touch("Tools/Rake.md");
        expect(opened).toHaveBeenCalledWith(
            { kind: "note", repoId: "sample", path: "Tools/Rake.md" },
            { newTab: true },
        );
    });

    it("lets a tap on a phone choose the note that 1 step waits for, and then opens", async () => {
        const world = open([], true);
        const opened = vi.spyOn(world.services.tabs, "open");
        const toast = vi.spyOn(world.services.overlays.toast, "show");
        await island("Tools");
        await fireEvent.click(screen.getByRole("button", { name: "1 step" }));
        expect(toast).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(shown()).toContain("North bed"));
        touch("Beds/North bed.md");
        expect(opened).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(shown()).toEqual(["Barrel", "North bed"]));
        expect(screen.queryByRole("region", { name: "North bed" })).toBeNull();
        touch("Beds/North bed.md", 100);
        expect(opened).toHaveBeenCalledTimes(1);
    });

    it("opens a note of the graph beside a note at once, from the list too", async () => {
        const world = open([], true, "Beds/North bed.md");
        const opened = vi.spyOn(world.services.tabs, "open");
        await fireEvent.click((await island("Barrel"))[0]);
        expect(opened).toHaveBeenCalledTimes(1);
    });

    it("shows the card of a tapped note in a wide window", async () => {
        const world = open();
        const opened = vi.spyOn(world.services.tabs, "open");
        await fireEvent.click((await island("Beds"))[0]);
        await vi.waitFor(() => expect(shown()).toContain("North bed"));
        touch("Beds/North bed.md");
        await screen.findByRole("region", { name: "North bed" });
        expect(opened).not.toHaveBeenCalled();
    });

    it("shows all notes of a folder with folders from its menu", async () => {
        const world = open();
        await fireEvent.contextMenu((await island("Tools"))[0]);
        const menu = get(world.services.overlays.store.menu)!;
        const items = menu.entries.filter((one) => Menu.isItem(one));
        const all = items.find((item) => item.label === "Show all notes in here")!;
        all.pick!(all);
        await vi.waitFor(() => expect(shown()).toEqual(["Barrel", "Beds", "Rake", "Tools"]));
        await fireEvent.click(screen.getByRole("button", { name: "Go inside Tools" }));
        await vi.waitFor(() => expect(shown()).toEqual(["Rake", "Water"]));
    });

    it("makes every folder in the path a button, also a skipped one", async () => {
        open(["Sheds/Old/Paint/Red/Tin", "Sheds/Old/Paint/Blue/Jar"]);
        await fireEvent.click((await island("Sheds"))[0]);
        await vi.waitFor(() => expect(shown()).toEqual(["Blue", "Red"]));
        expect(up()).toEqual(["All folders", "Sheds", "Old"]);
        await fireEvent.click(screen.getByRole("button", { name: "Sheds" }));
        await vi.waitFor(() => expect(shown()).toEqual(["Old"]));
        expect(up()).toEqual(["All folders"]);
        // The way down skips as before.
        await fireEvent.click((await island("Old"))[0]);
        await vi.waitFor(() => expect(shown()).toEqual(["Blue", "Red"]));
    });

    // A sync that brings the given notes and takes others away.
    async function sync(world: World, add: string[], drop: string[] = []): Promise<void> {
        const data = await world.api.getGraph("sample");
        const nodes = data.nodes.filter((node) => !drop.includes(node.path));
        for (const name of add) {
            const [folder, title] = [name.slice(0, name.lastIndexOf("/")), name.split("/").pop()!];
            nodes.push({ path: `${name}.md`, title, folder, links: 0 });
        }
        const read = vi.mocked(world.api.getGraph).mockResolvedValue({ nodes, edges: data.edges });
        const before = read.mock.calls.length;
        world.api.events.emitRepoChanged({ repo_id: "sample", paths: [], source: "Sync" });
        await vi.waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(before));
        await new Promise((done) => setTimeout(done, 20));
    }

    it("keeps the level that a click led to when a sync changes the graph", async () => {
        const world = open(["Sheds/Old/Paint/Red/Tin", "Sheds/Old/Paint/Blue/Jar"]);
        await fireEvent.click((await island("Sheds"))[0]);
        await vi.waitFor(() => expect(shown()).toEqual(["Blue", "Red"]));
        await sync(world, ["Sheds/Loose"]);
        expect(shown()).toEqual(["Blue", "Red"]);
    });

    it("keeps the first level when a sync leaves it with one folder only", async () => {
        const world = open();
        await island("Tools");
        await sync(world, [], ["Beds/North bed.md"]);
        await vi.waitFor(() => expect(shown()).toEqual(["Tools"]));
    });

    it("drops a request when the graph does not load", async () => {
        const world = open();
        vi.mocked(world.api.getGraph).mockRejectedValue(new Error("gone"));
        world.api.events.emitRepoChanged({ repo_id: "sample", paths: [], source: "Sync" });
        await screen.findByRole("alert");
        MapRequests.shared.ask("sample", "Tools");
        await vi.waitFor(() => expect(get(MapRequests.shared.asked)).toBeNull());
    });

    it("drops a request when the page goes away before it could show it", async () => {
        const world = open();
        vi.mocked(world.api.getGraph).mockReturnValue(new Promise(() => {}));
        page.unmount();
        MapRequests.shared.ask("sample", "Tools");
        render(Harness, {
            props: {
                services: world.services,
                screen: GraphScreen,
                props: { repoId: "sample", active: true },
            },
        }).unmount();
        expect(get(MapRequests.shared.asked)).toBeNull();
    });

    it("shows a folder on the map when asked, also when the page shows already", async () => {
        open(["Sheds/Paint/Tin", "Sheds/Wood/Peg"]);
        MapRequests.shared.ask("sample", "Sheds");
        await vi.waitFor(() => expect(shown()).toEqual(["Paint", "Wood"]));
        await fireEvent.click(screen.getByRole("button", { name: "All notes" }));
        MapRequests.shared.ask("sample", "Tools/Water");
        await vi.waitFor(() => expect(shown()).toEqual(["Barrel", "Rake", "Water"]));
        expect(get(MapRequests.shared.asked)).toBeNull();
    });

    it("finds a note in a closed island and shows its card", async () => {
        open();
        await island("Tools");
        await find("Barrel");
        await vi.waitFor(() => expect(shown()).toContain("Barrel"));
        const card = await screen.findByRole("region", { name: "Barrel" });
        expect(within(card).getByRole("button", { name: "Open note" })).toBeTruthy();
    });

    it("offers a note without its accents, and by words of its name and folder", async () => {
        open(["Beds/Océane", "Beds/Bed map"]);
        await fireEvent.click(screen.getByRole("button", { name: "Find a note" }));
        const box = screen.getByRole("searchbox", { name: "Find a note" });
        await vi.waitFor(() => expect(screen.getByText(/5 notes/)).toBeInTheDocument());

        await fireEvent.input(box, { target: { value: "Oceane" } });
        await vi.waitFor(() => expect(offered()).toEqual(["Océane"]));
        await fireEvent.input(box, { target: { value: "map beds" } });
        await vi.waitFor(() => expect(offered()).toEqual(["Bed map"]));
        await fireEvent.input(box, { target: { value: "" } });
        expect(offered()).toEqual([]);
    });

    it("opens on Enter the first hit of the words as they are now, not of older ones", async () => {
        open();
        await fireEvent.click(screen.getByRole("button", { name: "Find a note" }));
        const box = screen.getByRole("searchbox", { name: "Find a note" });
        await fireEvent.input(box, { target: { value: "North" } });
        await vi.waitFor(() => expect(offered()).toEqual(["North bed"]));

        await fireEvent.input(box, { target: { value: "Barrel" } });
        await fireEvent.keyDown(box, { key: "Enter" });

        expect(await screen.findByRole("region", { name: "Barrel" })).toBeInTheDocument();
        expect(screen.queryByRole("region", { name: "North bed" })).toBeNull();
    });

    it.each(["the words change", "the field closes"])(
        "opens nothing after Enter when %s before the answer",
        async (what) => {
            open();
            await fireEvent.click(screen.getByRole("button", { name: "Find a note" }));
            const box = screen.getByRole("searchbox", { name: "Find a note" });
            await fireEvent.input(box, { target: { value: "North" } });
            await fireEvent.keyDown(box, { key: "Enter" });

            if (what === "the words change") {
                await fireEvent.input(box, { target: { value: "Barrel" } });
            } else await fireEvent.keyDown(box, { key: "Escape" });
            await new Promise((done) => setTimeout(done, 200));

            expect(screen.queryByRole("region", { name: /North bed|Barrel/ })).toBeNull();
        },
    );

    it("names the folder colors and the notes with no links", async () => {
        open();
        await fireEvent.click(screen.getByRole("button", { name: "All notes" }));
        expect(await screen.findByRole("button", { name: /Beds/ })).toBeInTheDocument();
        const unlinked = screen.getByRole("switch", { name: "Show notes with no links" });
        expect(screen.getByText("Show notes with no links (1)")).toBeInTheDocument();
        expect(screen.getByText("2 notes, 1 link")).toBeInTheDocument();
        await fireEvent.click(unlinked);
        expect(await screen.findByText("3 notes, 1 link")).toBeInTheDocument();
    });

    it("shows a card of the found note", async () => {
        open();
        await island("Beds");
        await find("North bed");
        const card = await screen.findByRole("region", { name: "North bed" });
        expect(await screen.findByText("The north bed by Barrel dries first.")).toBeInTheDocument();
        expect(card).toHaveTextContent("Linked from");
        expect(card).toHaveTextContent("Barrel");
        expect(screen.getByRole("button", { name: "Open note" })).toBeInTheDocument();
        await fireEvent.click(screen.getByRole("button", { name: "Close" }));
        expect(screen.queryByRole("region", { name: "North bed" })).toBeNull();
    });

    it("shows all notes when steps are chosen first, then the notes near the found one", async () => {
        const world = open();
        await fireEvent.click(screen.getByRole("button", { name: "All notes" }));
        await screen.findByRole("button", { name: /Beds/ });
        const toast = vi.spyOn(world.services.overlays.toast, "show");
        await fireEvent.click(screen.getByRole("switch", { name: "Show notes with no links" }));
        const list = () => screen.queryAllByText("Rake").length;
        await vi.waitFor(() => expect(list()).toBeGreaterThan(0));

        await fireEvent.click(screen.getByRole("button", { name: "1 step" }));
        expect(toast).not.toHaveBeenCalled();
        expect(list()).toBeGreaterThan(0);

        await find("North bed");
        await vi.waitFor(() => expect(list()).toBe(0));
        expect(screen.queryAllByText("Barrel").length).toBeGreaterThan(0);
    });
});

describe("graph page, reset layout", () => {
    beforeEach(() => World.clear());

    const placed = [{ path: "Beds/", x: 90, y: 40 }];

    async function watch(world: ReturnType<typeof open>) {
        const save = vi.spyOn(world.api, "setGraphLayout").mockResolvedValue();
        const toast = vi.spyOn(world.services.overlays.toast, "show");
        await screen.findAllByRole("button", { name: "Beds" });
        return { save, toast };
    }

    it("says that the layout is reset, and Undo gives the places back", async () => {
        const world = open([], false, undefined, [], placed);
        const { save, toast } = await watch(world);
        await fireEvent.click(screen.getByRole("button", { name: "Reset layout" }));
        expect(toast).toHaveBeenCalledWith("Layout reset", {
            label: "Undo",
            run: expect.any(Function),
        });
        expect(save.mock.lastCall![1].released).toEqual(["Beds/"]);
        toast.mock.lastCall![1]!.run();
        expect(save.mock.lastCall![1].placed).toEqual(placed);
    });

    it("keeps the Undo when a second press takes no place", async () => {
        const world = open([], false, undefined, [], placed);
        const { save, toast } = await watch(world);
        const button = screen.getByRole("button", { name: "Reset layout" });
        await fireEvent.click(button);
        await fireEvent.click(button);
        toast.mock.lastCall![1]!.run();
        expect(save.mock.lastCall![1].placed).toEqual(placed);
    });

    it("offers no Undo when nothing was placed", async () => {
        const world = open();
        const { save, toast } = await watch(world);
        await fireEvent.click(screen.getByRole("button", { name: "Reset layout" }));
        expect(toast).toHaveBeenCalledWith("Layout reset", undefined);
        expect(save).not.toHaveBeenCalled();
    });

    it("has a button beside the search of the phone page, of the size of a finger", async () => {
        const world = open([], true);
        const { toast } = await watch(world);
        const head = render(Harness, {
            props: {
                services: world.services,
                screen: PhoneBar,
                props: { target: { kind: "graph", repoId: "sample" } },
                phone: world.phone,
            },
        });
        const bar = within(head.container);
        const button = await bar.findByRole("button", { name: "Reset layout" });
        const search = bar.getByRole("button", { name: "Search" });
        expect(button.nextElementSibling).toBe(search);
        // The head of a phone page makes each of its round buttons 48 px.
        expect(button.closest(".phone-top")).not.toBeNull();
        expect(button).toHaveClass("round");
        await fireEvent.click(button);
        expect(toast).toHaveBeenCalledWith("Layout reset", undefined);
    });
});

describe("graph page taps and picture", () => {
    let canvas: GraphCanvas;

    beforeEach(() => {
        World.clear();
        vi.restoreAllMocks();
        const draw = GraphCanvas.prototype.draw;
        vi.spyOn(GraphCanvas.prototype, "draw").mockImplementation(function (this: GraphCanvas) {
            canvas = this;
            draw.call(this);
        });
        // A picture with a size, so that the camera fits it.
        const size = (name: string, value: number) =>
            Object.defineProperty(HTMLCanvasElement.prototype, name, {
                configurable: true,
                get: () => value,
            });
        size("clientWidth", 800);
        size("clientHeight", 600);
    });
    afterEach(() => {
        delete (HTMLCanvasElement.prototype as { clientWidth?: number }).clientWidth;
        delete (HTMLCanvasElement.prototype as { clientHeight?: number }).clientHeight;
    });

    const view = () => (canvas as unknown as { view: GraphView }).view;
    const frame = () => new Promise((done) => setTimeout(done, 40));
    const chip = async (name: string) => {
        await fireEvent.click(screen.getByRole("button", { name }));
        await frame();
    };
    const card = () => screen.queryByRole("region", { name: "North bed" });
    // Where a note is on the screen.
    const spot = (path: string) => canvas.camera.toScreen(view().positionOf(path)!);
    const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
        expect(a.x).toBeCloseTo(b.x, 3);
        expect(a.y).toBeCloseTo(b.y, 3);
    };

    // Each tap at its own place, so that no two of them are one double tap.
    let at = 0;
    const tap = (under: string) => touch(under, (at += 100));

    const NORTH = "Beds/North bed.md";
    const BARREL = "Tools/Water/Barrel.md";
    const RAKE = "Tools/Rake.md";
    // Two linked notes at the top, which each picture shows with their line.
    const GATE = "Gate.md";
    const LATCH = "Latch.md";

    async function start(steps: string, small: boolean) {
        const world = open(["Gate", "Latch"], small, undefined, [["Gate", "Latch"]]);
        const opened = vi.spyOn(world.services.tabs, "open");
        await screen.findAllByRole("button", { name: "Tools" });
        if (steps !== "Map") await chip(steps);
        else await frame();
        const paths = () => opened.mock.calls.map(([target]) => (target as { path: string }).path);
        return { world, paths };
    }

    const cases = ["Map", "All notes", "1 step", "2 steps"].flatMap((steps) =>
        [true, false].map((small) => ({ steps, small, width: small ? "narrow" : "wide" })),
    );

    it.each(cases)(
        "opens a note with no links at once, and another on its second tap: $steps, $width",
        async ({ steps, small }) => {
            const { paths } = await start(steps, small);
            tap(RAKE);
            expect(paths()).toEqual([RAKE]);
            tap(GATE);
            await frame();
            tap(LATCH);
            await frame();
            expect(paths()).toEqual([RAKE]);
            expect(view().focused).toBe(LATCH);
            tap(LATCH);
            expect(paths()).toEqual([RAKE, LATCH]);
        },
    );

    it.each(cases)(
        "opens a note once on a double tap: $steps, $width",
        async ({ steps, small }) => {
            const { paths } = await start(steps, small);
            touch(GATE);
            // The picture changed, and another note is under the finger.
            await frame();
            touch(LATCH);
            expect(paths()).toEqual([GATE]);
        },
    );

    it("shows no card on a phone, also not after a note was found", async () => {
        const { paths } = await start("All notes", true);
        tap(NORTH);
        await frame();
        expect(card()).toBeNull();
        await find("Barrel");
        await frame();
        expect(screen.queryByRole("region", { name: "Barrel" })).toBeNull();
        tap(BARREL);
        expect(paths()).toEqual([BARREL]);
    });

    it("opens a note from the list at once, also one with links", async () => {
        const { paths } = await start("All notes", false);
        await fireEvent.click(screen.getAllByRole("button", { name: "North bed" })[0]);
        expect(paths()).toEqual([NORTH]);
    });

    // A camera that no fit gives.
    function moved() {
        canvas.stay();
        Object.assign(canvas.camera, { x: 50, y: 60, scale: 0.8 });
    }
    const camera = () => [canvas.camera.x, canvas.camera.y, canvas.camera.scale];

    it("leaves the picture as it is between all notes and the steps with no note", async () => {
        await start("All notes", false);
        moved();
        for (const next of ["1 step", "2 steps", "All notes"]) {
            await chip(next);
            expect(camera(), next).toEqual([50, 60, 0.8]);
        }
    });

    it("keeps the chosen note at its place between all notes and the steps", async () => {
        await start("All notes", false);
        moved();
        tap(NORTH);
        await frame();
        const before = spot(NORTH);
        for (const next of ["1 step", "2 steps", "All notes"]) {
            await chip(next);
            near(spot(NORTH), before);
            expect(canvas.camera.scale, next).toBe(0.8);
        }
    });

    it("makes a small picture large enough to read the names in the steps only", async () => {
        await start("All notes", false);
        moved();
        canvas.camera.scale = 0.3;
        tap(NORTH);
        await frame();
        const before = spot(NORTH);
        await chip("1 step");
        near(spot(NORTH), before);
        expect(canvas.camera.scale).toBe(0.6);
        await chip("All notes");
        expect(canvas.camera.scale).toBe(0.6);
    });

    it("fits the picture from the map and to the map", async () => {
        await start("Map", false);
        for (const next of ["All notes", "Map"]) {
            moved();
            await chip(next);
            expect(camera(), next).not.toEqual([50, 60, 0.8]);
        }
    });

    it.each(["1 step", "2 steps"])(
        "goes back on a phone from %s to all notes with the note at its place",
        async (steps) => {
            const { world } = await start(steps, true);
            tap(NORTH);
            await frame();
            moved();
            const before = spot(NORTH);
            expect(await world.phone.back()).toBe(true);
            await frame();
            expect(screen.getByRole("button", { name: "All notes" })).toHaveAttribute(
                "aria-pressed",
                "true",
            );
            near(spot(NORTH), before);
            expect(canvas.camera.scale).toBe(0.8);
        },
    );

    it.each([true, false])(
        "opens the map where the note is, with nothing chosen (narrow %s)",
        async (small) => {
            const { world } = await start("1 step", small);
            tap(NORTH);
            await frame();
            await chip("Map");
            expect(view().node(NORTH)).not.toBeNull();
            expect(view().focused).toBeNull();
            expect(card()).toBeNull();
            expect(await world.phone?.back()).not.toBe(true);
        },
    );

    it("fits the picture at each change of the steps beside a note", async () => {
        open([], false, NORTH);
        await screen.findAllByRole("button", { name: "Barrel" });
        await frame();
        moved();
        await chip("2 steps");
        expect(camera()).not.toEqual([50, 60, 0.8]);
    });

    it.each([true, false])(
        "opens a note at once when the map shows none of its lines (narrow %s)",
        async (small) => {
            const { paths } = await start("Map", small);
            await fireEvent.click(screen.getAllByRole("button", { name: "Tools" })[0]);
            await fireEvent.click((await screen.findAllByRole("button", { name: "Water" }))[0]);
            await screen.findAllByRole("button", { name: "Barrel" });
            await frame();
            tap(BARREL);
            expect(paths()).toEqual([BARREL]);
        },
    );

    it("shows and drops the card when the width of the window changes", async () => {
        const { world } = await start("All notes", true);
        tap(NORTH);
        await frame();
        expect(card()).toBeNull();
        world.phone.narrow = false;
        await frame();
        expect(card()).not.toBeNull();
        world.phone.narrow = true;
        await frame();
        expect(card()).toBeNull();
    });

    it.each(["Map", "All notes"])(
        "drops the choice on a phone with a tap on empty ground: %s",
        async (steps) => {
            const { world, paths } = await start(steps, true);
            tap(GATE);
            await frame();
            moved();
            touch(null, 700, 500);
            await frame();
            expect(view().focused).toBeNull();
            expect(camera()).toEqual([50, 60, 0.8]);
            expect(await world.phone.back()).not.toBe(true);
            tap(GATE);
            expect(paths()).toEqual([]);
        },
    );

    it.each([
        ["1 step", true],
        ["2 steps", true],
        ["All notes", false],
    ])("keeps the choice with a tap on empty ground: %s, narrow %s", async (steps, small) => {
        await start(steps, small);
        tap(GATE);
        await frame();
        touch(null, 700, 500);
        await frame();
        expect(view().focused).toBe(GATE);
    });

    // A sync that takes a note away.
    async function drop(world: World, path: string): Promise<void> {
        const data = await world.api.getGraph("sample");
        const nodes = data.nodes.filter((node) => node.path !== path);
        const edges = data.edges.filter((edge) => edge.a !== path && edge.b !== path);
        vi.mocked(world.api.getGraph).mockResolvedValue({ nodes, edges });
        world.api.events.emitRepoChanged({ repo_id: "sample", paths: [], source: "Sync" });
        await frame();
    }

    it.each([true, false])("drops the choice of a note that is gone (narrow %s)", async (small) => {
        const { world } = await start("All notes", small);
        tap(NORTH);
        await frame();
        await drop(world, NORTH);
        expect(card()).toBeNull();
        expect(view().focused).toBeNull();
        expect(await world.phone?.back()).not.toBe(true);
    });

    it.each(["All notes", "1 step", "2 steps"])(
        "leaves the picture as it is when the chosen note goes away: %s",
        async (steps) => {
            const { world } = await start(steps, true);
            tap(GATE);
            await frame();
            const before = camera();
            await drop(world, GATE);
            expect(view().focused).toBeNull();
            expect(camera()).toEqual(before);
        },
    );
});

describe("graph page with several notebooks", () => {
    beforeEach(() => World.clear());

    async function open(others: string[], broken?: string, loose = false, small = false) {
        const world = new World();
        for (const name of others) {
            await world.api.addRepo({ kind: "New", root: `C:/made-up/${name}` } as never);
        }
        const node = (path: string) => ({
            path,
            title: path.slice(5, -3),
            folder: "Beds",
            links: 0,
        });
        const read = vi.spyOn(world.api, "getGraph").mockResolvedValue({
            nodes: [
                node("Beds/North bed.md"),
                node("Beds/Rake.md"),
                ...(loose ? [{ path: "Gate.md", title: "Gate", folder: "", links: 0 }] : []),
            ],
            edges: [
                { a: "Beds/North bed.md", b: "Beds/Rake.md", links: [] },
                ...(loose ? [{ a: "Gate.md", b: "Beds/Rake.md", links: [] }] : []),
            ],
        });
        // The search reads the files of each notebook, not its graph.
        for (const { id } of await world.api.listRepos()) {
            for (const path of ["Beds/North bed.md", "Beds/Rake.md"]) {
                world.api.changeOnDisk(id, path, "");
            }
        }
        await world.services.repos.start();
        if (broken) {
            const { id } = get(world.services.repos.repos).find((one) => one.name === broken)!;
            const graph = await world.api.getGraph("sample");
            read.mockClear();
            read.mockImplementation(async (asked) => {
                if (asked === id) throw new Error("gone");
                return graph;
            });
        }
        const phone = small ? narrow(world) : undefined;
        render(Harness, {
            props: {
                services: world.services,
                screen: GraphScreen,
                props: { repoId: "sample", active: true },
                phone,
            },
        });
        return { world, read, phone: phone! };
    }

    const islands = () => screen.queryAllByRole("button", { name: "Beds" });

    it("shows each notebook beside the others, and one alone after a step inside", async () => {
        const { world } = await open(["Workshop"]);
        await vi.waitFor(() => expect(islands()).toHaveLength(2));
        expect(screen.getByRole("button", { name: "All shown" })).toBeInTheDocument();
        await fireEvent.contextMenu(islands()[1]);
        const menu = get(world.services.overlays.store.menu)!;
        const inside = menu.entries
            .filter((one) => Menu.isItem(one))
            .find((item) => item.label === "Go inside")!;
        inside.pick!(inside);
        await screen.findByRole("button", { name: "All notebooks" });
        expect(screen.queryByRole("navigation", { name: "Open another" })).toBeNull();
        await fireEvent.click(screen.getByRole("button", { name: "All notebooks" }));
        await vi.waitFor(() => expect(islands()).toHaveLength(2));
    });

    // Two notebooks on the graph tab of a phone, and the notes of the picture.
    async function among() {
        const made = await open(["Workshop"], undefined, true, true);
        made.phone.start();
        await made.world.services.tabs.open({ kind: "graph", repoId: "sample" });
        const notes = () => [
            ...document.querySelectorAll<HTMLElement>(
                "nav[aria-label='Notes and their links'] .note",
            ),
        ];
        const list = () =>
            notes()
                .map((note) => note.textContent?.trim())
                .sort();
        const tap = () =>
            fireEvent.click(notes().findLast((note) => note.textContent?.trim() === "Beds")!);
        const see = (...wanted: string[]) => vi.waitFor(() => expect(list()).toEqual(wanted));
        const all = () => see("Beds", "Beds", "Gate", "Gate");
        const notebook = () => see("Beds", "Gate");
        const folder = () => see("North bed", "Rake");
        await all();
        return { ...made, notes, tap, all, notebook, folder };
    }

    // The first button of the path of the map, which is the notebook.
    const top = () =>
        fireEvent.click(
            screen.getByRole("navigation", { name: "Folder of the map" }).querySelector("button")!,
        );

    it("goes back to all notebooks with one Back after one tap into a folder", async () => {
        const { phone, tap, all, folder } = await among();
        await tap();
        await folder();
        await phone.back();
        await all();
        phone.stop();
    });

    it("goes back to the notebook after a tap from inside it, also after a note", async () => {
        const { world, phone, notes, tap, all, notebook, folder } = await among();
        await tap();
        await folder();
        await top();
        await notebook();
        await tap();
        await folder();

        await fireEvent.click(notes()[0]);
        await vi.waitFor(() =>
            expect(get(phone.state).place).toMatchObject({ target: { kind: "note" } }),
        );
        phone.files();
        await tick();
        await world.services.tabs.open({ kind: "graph", repoId: "sample" });
        await tick();

        await phone.back();
        await notebook();
        await phone.back();
        await all();
        phone.stop();
    });

    it("goes back to the notebook after a move out of the folder and a tap back in", async () => {
        const { world, phone, tap, all, notebook, folder } = await among();
        await tap();
        await folder();
        const crumbs = screen.getByRole("navigation", { name: "Folder of the map" });
        const name = crumbs.querySelector("button")!.textContent;
        const { id } = get(world.services.repos.repos).find((one) => one.name === name)!;
        // As "Show in graph" of the menu of a folder asks for it.
        MapRequests.shared.ask(id, "");
        await notebook();
        await tap();
        await folder();

        await phone.back();
        await notebook();
        await phone.back();
        await all();
        phone.stop();
    });

    it("puts a note of one of several notebooks back after a pinch or a cancel", async () => {
        await open(["Workshop"], undefined, true);
        await vi.waitFor(() => expect(islands().length).toBeGreaterThan(1));
        let view!: AtlasView;
        let key = "";
        const hit = vi.spyOn(AtlasView.prototype, "hit").mockImplementation(function (
            this: AtlasView,
        ) {
            view = this;
            key = this.nodes.findLast((node) => !node.island)!.path;
            return { kind: "node", path: key };
        });
        const place = vi.spyOn(AtlasView.prototype, "place");
        const finger = (type: string, id: number, x: number) => {
            const event = new MouseEvent(type, { clientX: x, clientY: 0, button: 0 });
            Object.defineProperties(event, {
                pointerId: { value: id },
                pointerType: { value: "touch" },
            });
            document.querySelector("canvas")!.dispatchEvent(event);
        };
        const where = () => {
            const { x, y } = view.positionOf(key)!;
            return [Math.round(x), Math.round(y)];
        };

        for (const end of ["pinch", "cancel"]) {
            finger("pointerdown", 1, 0);
            const before = where();
            finger("pointermove", 1, 30);
            expect(where(), end).not.toEqual(before);
            if (end === "pinch") finger("pointerdown", 2, 200);
            else finger("pointercancel", 1, 30);
            expect(where(), end).toEqual(before);
            finger("pointerup", 1, 30);
            finger("pointerup", 2, 200);
        }
        expect(place).not.toHaveBeenCalled();
        // The tests after this one ask the real picture what is under a finger.
        hit.mockRestore();
    });

    it("opens the menu of a folder color that lets a finger through to the picture", async () => {
        // The picture has no size here, so that all notes would be under the finger.
        const hit = vi.spyOn(AtlasView.prototype, "hit").mockReturnValue(null);
        // A row of colors that is narrower than the circle of its notebook, so it shows.
        const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(10);
        const { world } = await open(["Workshop"], undefined, true, true);
        const colors = await screen.findByRole("group", { name: "Folder colors of Workshop" });
        // The circles of the map have their colors and names themselves.
        await vi.waitFor(() => expect(colors).toHaveClass("crowded"));
        await fireEvent.click(screen.getByRole("button", { name: "All notes" }));
        await vi.waitFor(() => expect(colors).not.toHaveClass("crowded"));
        const color = within(colors).getByRole("button", { name: "Beds" });
        vi.spyOn(color, "getBoundingClientRect").mockReturnValue(new DOMRect(300, 300, 60, 44));
        touch(null, 320, 320);
        // A browser sends the click of a tap after the finger left.
        await fireEvent.click(document.querySelector("canvas")!, { clientX: 320, clientY: 320 });
        await vi.waitFor(() => expect(get(world.services.overlays.store.menu)).not.toBeNull());
        const menu = get(world.services.overlays.store.menu)!;
        expect(menu.entries.filter((one) => Menu.isItem(one)).map((one) => one.label)).toEqual([
            "Leave out of the graph",
        ]);
        width.mockRestore();
        hit.mockRestore();
    });

    it("draws no row of folder colors that is wider than its notebook circle", async () => {
        const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(5000);
        const { world } = await open(["Workshop"], undefined, true, true);
        const menuOpen = () => get(world.services.overlays.store.menu);
        const colors = await screen.findByRole("group", { name: "Folder colors of Workshop" });
        await fireEvent.click(screen.getByRole("button", { name: "All notes" }));
        await vi.waitFor(() => expect(colors).toHaveClass("crowded"));
        const color = within(colors).getByRole("button", { name: "Beds" });
        vi.spyOn(color, "getBoundingClientRect").mockReturnValue(new DOMRect(300, 300, 60, 44));
        touch(null, 320, 320);
        await fireEvent.click(document.querySelector("canvas")!, { clientX: 320, clientY: 320 });
        await new Promise((done) => setTimeout(done, 20));
        expect(menuOpen()).toBeNull();
        width.mockRestore();
    });

    it("shows the folder colors under each name only, with the loose notes too", async () => {
        const { world } = await open(["Workshop"], undefined, true);
        const colors = await screen.findByRole("group", { name: "Folder colors of Workshop" });
        expect(within(colors).getByRole("button", { name: "Other folders" })).toBeInTheDocument();
        await fireEvent.click(screen.getByRole("button", { name: "All notes" }));
        const foot = screen.getByRole("group", { name: "Folder colors" });
        expect(within(foot).queryAllByRole("button")).toHaveLength(0);
        expect(screen.getByRole("switch", { name: "Show notes with no links" })).toBeVisible();
        await fireEvent.contextMenu(within(colors).getByRole("button", { name: "Beds" }));
        const entries = get(world.services.overlays.store.menu)!.entries;
        expect(entries.filter((one) => Menu.isItem(one)).map((one) => one.label)).toEqual([
            "Leave out of the graph",
        ]);
    });

    it("reads no graph of five notebooks until one is opened", async () => {
        const { read } = await open(["Workshop", "Recipes", "Stories", "Travel"]);
        const closed = await screen.findByRole("button", { name: /^Workshop/ });
        expect(screen.getByText("Click a notebook to see its notes")).toBeInTheDocument();
        expect(read).not.toHaveBeenCalled();
        await fireEvent.click(closed);
        const list = await screen.findByRole("navigation", { name: "Open another" });
        expect(list.querySelectorAll("button")).toHaveLength(4);
        expect(read).toHaveBeenCalledTimes(1);
    });

    it("opens the notebook of a folder that the map is asked to show", async () => {
        await open(["Workshop", "Recipes", "Stories", "Travel"]);
        await screen.findByRole("button", { name: /^Workshop/ });
        MapRequests.shared.ask("sample", "Beds");
        await screen.findByRole("button", { name: "All notebooks" });
        await vi.waitFor(() => expect(get(MapRequests.shared.asked)).toBeNull());
    });

    const menuItem = (world: World, label: string, at: HTMLElement) =>
        fireEvent.contextMenu(at).then(() => {
            const menu = get(world.services.overlays.store.menu)!;
            const item = menu.entries
                .filter((one) => Menu.isItem(one))
                .find((one) => one.label === label)!;
            item.pick!(item);
        });
    const repo = (world: World, name: string) =>
        get(world.services.repos.repos).find((one) => one.name === name)!;

    it("names a graph that did not load, and reads it again", async () => {
        const { read } = await open(["Workshop"], "Workshop");
        const line = await screen.findByText("Could not read Workshop.");
        await vi.waitFor(() => expect(islands()).toHaveLength(1));
        read.mockResolvedValue({ nodes: [], edges: [] });
        await fireEvent.click(screen.getByRole("button", { name: "Try again" }));
        await vi.waitFor(() => expect(line).not.toBeInTheDocument());
    });

    it("shows a hidden notebook that the map is asked for, with a way back", async () => {
        const { world } = await open(["Workshop"]);
        await vi.waitFor(() => expect(islands()).toHaveLength(2));
        await world.services.shown.toggle("sample");
        // One notebook is left, so the list of notebooks goes.
        await vi.waitFor(() =>
            expect(screen.queryByRole("button", { name: "All shown" })).toBeNull(),
        );
        MapRequests.shared.ask("sample", "Beds");
        await fireEvent.click(await screen.findByRole("button", { name: "All notebooks" }));
        await vi.waitFor(() =>
            expect(screen.queryByRole("button", { name: "All notebooks" })).toBeNull(),
        );
    });

    it("keeps the folder that shows when the other notebooks are hidden", async () => {
        const { world } = await open(["Workshop"]);
        await vi.waitFor(() => expect(islands()).toHaveLength(2));
        await menuItem(world, "Go inside", islands()[0]);
        await screen.findByRole("button", { name: "All notebooks" });
        await screen.findByRole("navigation", { name: "Folder of the map" });
        const picture = document.querySelector("canvas");
        await world.services.shown.toggle(repo(world, "Workshop").id);
        await vi.waitFor(() =>
            expect(screen.queryByRole("button", { name: "All notebooks" })).toBeNull(),
        );
        expect(document.querySelector("canvas")).toBe(picture);
        expect(screen.getByRole("navigation", { name: "Folder of the map" })).toBeInTheDocument();
    });

    it("goes to the map of a note that is deep in a notebook with nothing chosen", async () => {
        const world = new World();
        await world.api.addRepo({ kind: "New", root: "C:/made-up/Workshop" } as never);
        const node = (path: string, title: string, folder: string) => ({
            path,
            title,
            folder,
            links: 0,
        });
        vi.spyOn(world.api, "getGraph").mockResolvedValue({
            nodes: [
                node("Beds/North/Peas.md", "Peas", "Beds/North"),
                node("Beds/Rake.md", "Rake", "Beds"),
            ],
            edges: [{ a: "Beds/North/Peas.md", b: "Beds/Rake.md", links: [] }],
        });
        world.api.changeOnDisk("sample", "Beds/North/Peas.md", "");
        await world.services.repos.start();
        render(Harness, {
            props: {
                services: world.services,
                screen: GraphScreen,
                props: { repoId: "sample", active: true },
            },
        });
        await vi.waitFor(() => expect(islands()).toHaveLength(2));
        await fireEvent.click(screen.getByRole("button", { name: "All notes" }));
        await find("Peas");
        await screen.findByRole("region", { name: "Peas" });
        await fireEvent.click(screen.getByRole("button", { name: "Map" }));
        await screen.findByRole("button", { name: "All notebooks" });
        await vi.waitFor(() =>
            expect(screen.getAllByRole("button", { name: "Peas" }).length).toBeGreaterThan(0),
        );
        await new Promise((done) => setTimeout(done, 20));
        expect(screen.queryByRole("region", { name: "Peas" })).toBeNull();
    });

    it("resets the maps of several notebooks without a question", async () => {
        const { world } = await open(["Workshop"]);
        await vi.waitFor(() => expect(islands()).toHaveLength(2));
        const toast = vi.spyOn(world.services.overlays.toast, "show");
        await fireEvent.click(screen.getByRole("button", { name: "Reset layout" }));
        expect(get(world.services.overlays.store.question)).toBeNull();
        expect(toast).toHaveBeenCalledWith("Layout reset", undefined);
    });

    it("finds a note under the new name of its notebook", async () => {
        const { world } = await open(["Workshop"]);
        await vi.waitFor(() => expect(islands()).toHaveLength(2));
        const old = repo(world, "Workshop");
        await world.api.updateRepo(old.id, "Barn", old.settings);
        await vi.waitFor(() => expect(repo(world, "Barn")).toBeDefined());
        await find("Rake");
        await fireEvent.click(screen.getByRole("button", { name: "Find a note" }));
        await fireEvent.input(screen.getByRole("searchbox", { name: "Find a note" }), {
            target: { value: "Rake" },
        });
        expect(await screen.findByRole("button", { name: /Barn/ })).toBeInTheDocument();
    });

    it("names the notebooks when the folders of all of them are missing", async () => {
        const world = new World();
        await world.api.addRepo({ kind: "New", root: "C:/made-up/Workshop" } as never);
        const all = await world.api.listRepos();
        vi.spyOn(world.api, "listRepos").mockResolvedValue(
            all.map((one) => ({ ...one, missing: true })),
        );
        await world.services.repos.start();
        render(Harness, {
            props: {
                services: world.services,
                screen: GraphScreen,
                props: { repoId: "sample", active: true },
            },
        });
        await screen.findByText(`Could not read ${all.map((one) => one.name).join(", ")}.`);
        expect(screen.queryByText("The graph did not load.")).toBeNull();
    });

    it("says that all notebooks are hidden", async () => {
        const { world } = await open(["Workshop"]);
        for (const repo of get(world.services.repos.repos)) {
            await world.services.shown.toggle(repo.id);
        }
        await screen.findByText("All notebooks are hidden.");
        await fireEvent.click(screen.getByRole("button", { name: "Show all" }));
        await vi.waitFor(() => expect(islands()).toHaveLength(2));
    });
});

describe("Link to another note in the graph", () => {
    afterEach(() => vi.restoreAllMocks());

    it("opens the picker on the notes, and links the chosen one", async () => {
        const world = open([], false, "Beds/North bed.md");
        await world.services.repos.start();
        const link = vi.spyOn(world.api, "appendLink").mockResolvedValue({} as never);
        const search = vi.spyOn(world.api, "search");
        await vi.waitFor(() => expect(document.querySelector("canvas")).not.toBeNull());
        const menu = vi.spyOn(world.services.overlays.contextMenu, "open");
        // Asked for as the Menu key of the list of notes does.
        const list = await screen.findByRole("navigation", { name: "Notes and their links" });
        const row = within(list).getAllByRole("button", { name: "North bed" })[0];
        await fireEvent.contextMenu(row);
        const entry = menu.mock
            .lastCall![2].filter(Menu.isItem)
            .find((item) => item.label === "Link to another note")!;
        entry.pick!(entry);
        await screen.findByRole("dialog", { name: "Search" });
        const picker = screen.getByRole("dialog", { name: "Search" });
        for (const name of ["All", "Notes", "Artifacts"]) {
            expect(within(picker).queryByRole("button", { name })).toBeNull();
        }
        await vi.waitFor(() =>
            expect(search).toHaveBeenCalledWith(
                expect.objectContaining({ from_path: "Beds/North bed.md", kinds: ["Note"] }),
            ),
        );
        await fireEvent.click(await screen.findByRole("option", { name: /Rake/ }));
        await vi.waitFor(() =>
            expect(link).toHaveBeenCalledWith("sample", "Beds/North bed.md", "Tools/Rake.md"),
        );
        expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
    });
});
