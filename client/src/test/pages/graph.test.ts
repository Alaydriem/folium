import { fireEvent, render, screen } from "@testing-library/svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import GraphScreen from "../../components/screens/GraphScreen.svelte";
import { MapRequests } from "../../js/app/graph/MapRequests";
import { Menu } from "../../js/app/overlay/Menu";
import { World } from "../shell/world";
import Harness from "./Harness.svelte";

let page: ReturnType<typeof render>;

function open(extra: string[] = []) {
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
        placed: [],
        left_out: [],
        damaged_copy: null,
    });
    vi.spyOn(world.api, "openDocument").mockResolvedValue({
        text: "# North bed\n\nThe **north** bed by [[Tools/Water/Barrel]] dries first.\n",
    } as never);
    page = render(Harness, {
        props: {
            services: world.services,
            screen: GraphScreen,
            props: { repoId: "sample", active: true },
        },
    });
    return world;
}

async function find(name: string): Promise<void> {
    await fireEvent.click(screen.getByRole("button", { name: "Find a note" }));
    const box = screen.getByRole("searchbox", { name: "Find a note" });
    await fireEvent.input(box, { target: { value: name } });
    await fireEvent.keyDown(box, { key: "Enter" });
}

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

    it("finds a note in a closed island and names its links to other folders", async () => {
        open();
        await island("Tools");
        await find("Barrel");
        await vi.waitFor(() => expect(shown()).toContain("Barrel"));
        const card = await screen.findByRole("region", { name: "Barrel" });
        expect(card).toHaveTextContent("1 linked note");
    });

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

    it("asks for a note when steps are chosen first, then shows the notes near it", async () => {
        const world = open();
        await fireEvent.click(screen.getByRole("button", { name: "All notes" }));
        await screen.findByRole("button", { name: /Beds/ });
        const toast = vi.spyOn(world.services.overlays.toast, "show");
        await fireEvent.click(screen.getByRole("switch", { name: "Show notes with no links" }));
        const list = () => screen.queryAllByText("Rake").length;
        await vi.waitFor(() => expect(list()).toBeGreaterThan(0));

        await fireEvent.click(screen.getByRole("button", { name: "1 step" }));
        expect(toast).toHaveBeenCalledWith("Now click a note");
        expect(list()).toBeGreaterThan(0);

        await find("North bed");
        await vi.waitFor(() => expect(list()).toBe(0));
        expect(screen.queryAllByText("Barrel").length).toBeGreaterThan(0);
    });
});
