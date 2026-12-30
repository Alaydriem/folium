import { fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LibraryFolders } from "../../components/library/LibraryFolders";
import LibraryScreen from "../../components/screens/LibraryScreen.svelte";
import { LibraryManager } from "../../js/app/LibraryManager";
import type { ArtifactItem } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import { CodeColorProbe } from "../code_colors";
import Harness from "./Harness.svelte";

function link(from_path: string, to_path: string) {
    return { from_path, to_path, raw: "", start: 0, end: 0, sentence: "", choices: [] };
}

function open(files?: ArtifactItem[]) {
    const world = new World();
    const at = (path: string, kind: "Artifact" | "Image", preview: string | null) => ({
        path,
        name: path.slice(path.lastIndexOf("/") + 1),
        kind,
        modified_ms: 1,
        preview,
        waits: false,
    });
    const listed = files ?? [
        at("Beds/Bed map.html", "Artifact", "data:image/png;base64,AAAA"),
        at("Tools/Clock.html", "Artifact", null),
        at("Tools/Barrel.png", "Image", "data:image/png;base64,BBBB"),
    ];
    // The search reads the files of the repo, not the list.
    if (!files) listed.forEach(({ path }) => world.api.changeOnDisk("sample", path, ""));
    vi.spyOn(world.api, "listArtifacts").mockResolvedValue(listed);
    vi.spyOn(world.api, "artifactPreview").mockResolvedValue(null);
    vi.spyOn(world.api, "noteLinks").mockImplementation(async (_, path) => ({
        outgoing: [],
        incoming: path.endsWith("Bed map.html")
            ? [link("Beds/North bed.md", path), link("Plan.md", path)]
            : [],
    }));
    void world.services.repos.start();
    render(Harness, {
        props: {
            services: world.services,
            screen: LibraryScreen,
            props: { repoId: "sample", path: "", active: true },
        },
    });
    return world;
}

const card = (name: string) => screen.queryByRole("button", { name });

describe("library page", () => {
    beforeEach(async () => {
        // The test page has no layout, so each card counts as in view.
        vi.stubGlobal(
            "IntersectionObserver",
            class {
                constructor(private readonly report: (entries: object[]) => void) {}
                observe(): void {
                    this.report([{ isIntersecting: true }]);
                }
                disconnect(): void {}
            },
        );
        await World.clear();
    });
    afterEach(() => void vi.unstubAllGlobals());

    it("shows the real preview, and a drawn stand-in only without one", async () => {
        open();
        const map = await screen.findByRole("button", { name: "Bed map, Beds" });
        expect(map.querySelector("img")).toHaveAttribute("src", "data:image/png;base64,AAAA");
        expect(card("Clock, Tools")!.querySelector("img")).toBeNull();
        expect(card("Clock, Tools")!.querySelector("svg")).not.toBeNull();
    });

    it("shows a picture that was made ahead, as soon as it is told", async () => {
        const world = open();
        const clock = await screen.findByRole("button", { name: "Clock, Tools" });
        world.api.events.emitPreviewTaken({
            repo_id: "sample",
            path: "Tools/Clock.html",
            modified_ms: 1,
            address: "data:image/png;base64,CCCC",
        });
        await vi.waitFor(() =>
            expect(clock.querySelector("img")).toHaveAttribute("src", "data:image/png;base64,CCCC"),
        );
    });

    it("shows a plain surface for a large picture until its small copy is told", async () => {
        const world = open([
            {
                path: "Beds/Orchard.png",
                name: "Orchard.png",
                kind: "Image",
                modified_ms: 1,
                preview: null,
                waits: true,
            },
        ]);
        const orchard = await screen.findByRole("button", { name: "Orchard, Beds" });
        // No address of the large file, and no drawing either.
        expect(orchard.querySelector("img")).toBeNull();
        expect(orchard.querySelector(".picture svg")).toBeNull();
        await vi.waitFor(() =>
            expect(world.api.artifactPreview).toHaveBeenCalledWith("sample", "Beds/Orchard.png"),
        );
        world.api.events.emitPreviewTaken({
            repo_id: "sample",
            path: "Beds/Orchard.png",
            modified_ms: 1,
            address: "artifact://localhost/preview/small.jpg",
        });
        await vi.waitFor(() =>
            expect(orchard.querySelector("img")).toHaveAttribute(
                "src",
                "artifact://localhost/preview/small.jpg",
            ),
        );
        // A copy holds the whole picture, so the card does not cut it.
        expect(orchard.querySelector("img")).toHaveClass("copy");
    });

    const large = (): ArtifactItem => ({
        path: "Beds/Orchard.png",
        name: "Orchard.png",
        kind: "Image",
        modified_ms: 1,
        preview: null,
        waits: true,
    });

    it("shows the drawing for a large picture that gives no copy", async () => {
        const world = open([large()]);
        vi.mocked(world.api.artifactPreview).mockRejectedValue("no picture can be made");
        const orchard = await screen.findByRole("button", { name: "Orchard, Beds" });
        await vi.waitFor(() => expect(orchard.querySelector(".picture svg")).not.toBeNull());
        expect(orchard.querySelector("img")).toBeNull();
    });

    it("shows the drawing when a round tells that a copy cannot be made", async () => {
        const world = open([large()]);
        const orchard = await screen.findByRole("button", { name: "Orchard, Beds" });
        world.api.events.emitPreviewTaken({
            repo_id: "sample",
            path: "Beds/Orchard.png",
            modified_ms: 1,
            address: null,
        });
        await vi.waitFor(() => expect(orchard.querySelector(".picture svg")).not.toBeNull());
        expect(orchard.querySelector("img")).toBeNull();
    });

    it("says which notes use a file", async () => {
        open();
        expect(await screen.findByText("Used in North bed and 1 more")).toBeInTheDocument();
        expect(await screen.findAllByText("Not used in a note")).toHaveLength(2);
    });

    it("finds a file without its accents, and by words of its name and folder", async () => {
        const world = new World();
        const listed = ["Beds/Bed map.html", "Beds/Océane.html", "Tools/Clock.html"].map(
            (path): ArtifactItem => ({
                path,
                name: path.slice(path.lastIndexOf("/") + 1),
                kind: "Artifact",
                modified_ms: 1,
                preview: null,
                waits: false,
            }),
        );
        listed.forEach(({ path }) => world.api.changeOnDisk("sample", path, ""));
        vi.spyOn(world.api, "listArtifacts").mockResolvedValue(listed);
        vi.spyOn(world.api, "artifactPreview").mockResolvedValue(null);
        void world.services.repos.start();
        render(Harness, {
            props: {
                services: world.services,
                screen: LibraryScreen,
                props: { repoId: "sample", path: "", active: true },
            },
        });
        await vi.waitFor(() => expect(card("Clock, Tools")).not.toBeNull());
        const field = screen.getByPlaceholderText("Filter by name or folder");
        const cards = () => document.querySelectorAll(".artifact-card").length;

        for (const [words, name] of [
            ["Oceane", /^Océane,/],
            ["map beds", /^Bed map,/],
        ] as const) {
            await fireEvent.input(field, { target: { value: words } });
            await vi.waitFor(() => {
                expect(screen.getByRole("button", { name })).toBeInTheDocument();
                expect(cards()).toBe(1);
            });
        }
        await fireEvent.input(field, { target: { value: "" } });
        await tick();
        expect(cards()).toBe(3);
    });

    it("narrows by kind with a chip", async () => {
        open();
        await screen.findByRole("button", { name: "Bed map, Beds" });
        await fireEvent.click(screen.getByRole("button", { name: "Pictures" }));
        expect(card("Bed map, Beds")).toBeNull();
        expect(card("Barrel, Tools")).not.toBeNull();
        expect(screen.getByRole("button", { name: "Pictures" })).toHaveAttribute(
            "aria-pressed",
            "true",
        );
    });

    it("narrows by a folder from the menu", async () => {
        const world = open();
        const menu = vi
            .spyOn(world.services.overlays.contextMenu, "open")
            .mockImplementation(() => null);
        await screen.findByRole("button", { name: "Bed map, Beds" });
        await fireEvent.click(screen.getByRole("button", { name: "All folders" }));
        const entries = menu.mock.calls[0][2] as unknown as { label: string; pick: () => void }[];
        entries.find((entry) => entry.label === "Beds")!.pick();
        await vi.waitFor(() => expect(card("Clock, Tools")).toBeNull());
        expect(card("Bed map, Beds")).not.toBeNull();
    });
});

describe("code files in the library", () => {
    const WATER = "# Which beds wait for water.\nimport json\n\nDRY_DAYS = 3\n";

    beforeEach(async () => {
        vi.stubGlobal(
            "IntersectionObserver",
            class {
                constructor(private readonly report: (entries: object[]) => void) {}
                observe(): void {
                    this.report([{ isIntersecting: true }]);
                }
                disconnect(): void {}
            },
        );
        await World.clear();
    });
    afterEach(() => void vi.unstubAllGlobals());

    // The files of the sample notebook are replaced by made-up ones of the garden.
    async function garden(files: Record<string, string>) {
        const world = new World();
        for (const { path } of await world.api.listArtifacts("sample")) {
            await world.api.deleteEntry("sample", path);
        }
        for (const [path, text] of Object.entries(files)) {
            world.api.changeOnDisk("sample", path, text);
        }
        void world.services.repos.start();
        render(Harness, {
            props: {
                services: world.services,
                screen: LibraryScreen,
                props: { repoId: "sample", path: "", active: true },
            },
        });
        return world;
    }

    const FILES = {
        "Beds/Bed map.html": "page",
        "Tools/water.py": WATER,
        "Tools/seed order.txt": "thyme",
    };
    const chip = (name: string) => screen.queryByRole("button", { name });
    const showCode = async () =>
        fireEvent.click(await screen.findByRole("button", { name: "Code" }));
    const cards = () =>
        [...document.querySelectorAll(".artifact-card")].map(
            (one) => one.getAttribute("aria-label")!.split(",")[0],
        );

    it("keeps code out of All, and shows under Code only files with a language", async () => {
        await garden(FILES);
        await screen.findByRole("button", { name: "Bed map, Beds" });
        expect(cards()).toEqual(["Bed map"]);
        await showCode();
        await vi.waitFor(() => expect(cards()).toEqual(["water.py"]));
        await fireEvent.click(chip("Pages")!);
        expect(cards()).toEqual(["Bed map"]);
    });

    it("has the filters in this order", async () => {
        await garden(FILES);
        await screen.findByRole("button", { name: "Code" });
        const names = ["All", "Pages", "Pictures", "Code", "Documents"];
        const found = screen
            .getAllByRole("button")
            .map((one) => one.textContent!.trim())
            .filter((text) => names.includes(text));
        expect(found).toEqual(names);
    });

    it("has no Code filter without a file that has a language", async () => {
        await garden({ "Beds/Bed map.html": "page", "Tools/seed order.txt": "thyme" });
        await screen.findByRole("button", { name: "Bed map, Beds" });
        expect(chip("Code")).toBeNull();
    });

    it("shows All again when the last code file is gone", async () => {
        const world = await garden(FILES);
        await showCode();
        await screen.findByRole("button", { name: "water.py, Tools" });
        await world.api.deleteEntry("sample", "Tools/water.py");

        await screen.findByRole("button", { name: "Bed map, Beds" });
        expect(chip("Code")).toBeNull();
        expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
    });

    it("shows the first lines with their colors, and reads them again after a change", async () => {
        const world = await garden(FILES);
        await showCode();
        const water = await screen.findByRole("button", { name: "water.py, Tools" });
        await vi.waitFor(() => {
            expect(water.querySelector("pre")).toHaveTextContent("# Which beds wait for water.");
            const word = [...water.querySelectorAll("pre span")].find(
                (one) => one.textContent === "import",
            );
            expect(word?.className).toBeTruthy();
        });
        expect(water.querySelector("pre")!.textContent).toBe(WATER);

        world.api.changeOnDisk("sample", "Tools/water.py", "import csv\n");

        await vi.waitFor(() =>
            expect(water.querySelector("pre")!.textContent).toBe("import csv\n"),
        );
    });

    it("does not read a file again when its card comes back into view", async () => {
        const reports: ((entries: object[]) => void)[] = [];
        vi.stubGlobal(
            "IntersectionObserver",
            class {
                constructor(private readonly report: (entries: object[]) => void) {}
                observe(): void {
                    reports.push(this.report);
                    this.report([{ isIntersecting: true }]);
                }
                disconnect(): void {}
            },
        );
        const world = await garden(FILES);
        const read = vi.spyOn(world.api, "textHead");
        await showCode();
        const water = await screen.findByRole("button", { name: "water.py, Tools" });
        await vi.waitFor(() => expect(water.querySelector("pre")).toHaveTextContent("DRY_DAYS"));

        for (const seen of [false, true]) {
            reports.forEach((report) => report([{ isIntersecting: seen }]));
            await tick();
        }

        expect(read).toHaveBeenCalledTimes(1);
        expect(water.querySelector("pre")).toHaveTextContent("DRY_DAYS");
    });

    it.each([
        [
            "water.py",
            "def thirsty(beds):\n    return len(beds)\n",
            { thirsty: "water", len: "water", beds: undefined },
        ],
        [
            "labels.mjs",
            "class Labels {\n    static print(bed) {\n        return bed.name;\n    }\n}\nwater();\nlet bed = { row: 1 };\n",
            { Labels: "water", print: "water", water: "water", name: undefined, row: undefined },
        ],
        ["beds.json", '{ "name": "North" }', { '"name"': "leaf", '"North"': "leaf" }],
    ])("colors the names in %s as the drawing does", async (name, text, wanted) => {
        await garden({ [`Tools/${name}`]: text });
        await showCode();
        const card = await screen.findByRole("button", { name: `${name}, Tools` });

        await vi.waitFor(() => {
            const spans = [...card.querySelectorAll("pre span")];
            for (const [word, color] of Object.entries(wanted)) {
                const span = spans.findLast((one) => one.textContent === word);
                expect([word, CodeColorProbe.of(span)]).toEqual([
                    word,
                    color && `var(--color-${color})`,
                ]);
            }
        });
    });

    it("opens a code tab with a press", async () => {
        const world = await garden(FILES);
        const open = vi.spyOn(world.services.tabs, "open");
        await showCode();
        await fireEvent.click(await screen.findByRole("button", { name: "water.py, Tools" }));
        expect(open).toHaveBeenCalledWith(
            { kind: "code", repoId: "sample", path: "Tools/water.py" },
            { newTab: true },
        );
    });

    it("finds a code file by its name", async () => {
        await garden({ ...FILES, "Tools/beds.json": "[]" });
        await showCode();
        await screen.findByRole("button", { name: "water.py, Tools" });
        await fireEvent.input(screen.getByPlaceholderText("Filter by name or folder"), {
            target: { value: "beds" },
        });
        await vi.waitFor(() => expect(cards()).toEqual(["beds.json"]));
    });
});

// Made-up files, the newest first, so the order of the list is the order of the numbers.
function beds(count: number, folders = 50): ArtifactItem[] {
    return Array.from({ length: count }, (_, at) => ({
        path: `Garden/Bed ${at % folders}/plant ${at}.html`,
        name: `plant ${at}.html`,
        kind: "Artifact" as const,
        modified_ms: count - at,
        preview: null,
        waits: false,
    }));
}

describe("a library of many files", () => {
    // The test page has no layout, so the measures are given: four columns, cards of 280 px,
    // a gap of 20 px and a screen of 800 px.
    let resized: Set<() => void>;
    let columns: number;
    let height: number;

    beforeEach(async () => {
        resized = new Set();
        columns = 4;
        height = 800;
        vi.stubGlobal(
            "IntersectionObserver",
            class {
                constructor(private readonly report: (entries: object[]) => void) {}
                observe(): void {
                    this.report([{ isIntersecting: true }]);
                }
                disconnect(): void {}
            },
        );
        vi.stubGlobal(
            "ResizeObserver",
            class {
                constructor(private readonly report: () => void) {}
                observe(): void {
                    resized.add(this.report);
                }
                disconnect(): void {
                    resized.delete(this.report);
                }
            },
        );
        vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => height);
        vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
            this: HTMLElement,
        ) {
            return this.classList.contains("artifact-card") ? 280 : 0;
        });
        const real = window.getComputedStyle.bind(window);
        vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
            const style = real(element, pseudo);
            if (!element.classList.contains("grid")) return style;
            return new Proxy(style, {
                get(target, name) {
                    if (name === "gridTemplateColumns")
                        return Array(columns).fill("200px").join(" ");
                    if (name === "rowGap") return "20px";
                    const value = Reflect.get(target, name);
                    return typeof value === "function" ? value.bind(target) : value;
                },
            });
        });
        await World.clear();
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    async function many() {
        const world = new World();
        const files = beds(5000);
        vi.spyOn(world.api, "listArtifacts").mockImplementation(async () => [...files]);
        vi.spyOn(world.api, "artifactPreview").mockResolvedValue(null);
        vi.spyOn(world.api, "noteLinks").mockResolvedValue({ outgoing: [], incoming: [] });
        void world.services.repos.start();
        render(Harness, {
            props: {
                services: world.services,
                screen: LibraryScreen,
                props: { repoId: "sample", path: "", active: true },
            },
        });
        await screen.findByRole("button", { name: "plant 0, Bed 0" });
        await layout();
        const scroller = document.querySelector<HTMLElement>(".scroll")!;
        return { world, files, scroller };
    }

    // A change of size is read with the next frame.
    async function layout(): Promise<void> {
        resized.forEach((report) => report());
        await new Promise((frame) => requestAnimationFrame(frame));
        await tick();
    }
    const cards = () => document.querySelectorAll<HTMLElement>(".artifact-card");
    const plant = (at: number) => card(`plant ${at}, Bed ${at % 50}`);

    async function scroll(scroller: HTMLElement, top: number): Promise<void> {
        scroller.scrollTop = top;
        await fireEvent.scroll(scroller);
    }

    it("has only the cards near the screen in the page", async () => {
        await many();
        expect(cards().length).toBeGreaterThan(8);
        expect(cards().length).toBeLessThan(80);
        expect(plant(0)).not.toBeNull();
        expect(plant(4999)).toBeNull();
    });

    it("shows the files of the middle after a scroll to the middle", async () => {
        const { scroller } = await many();
        // 300 px for each row: the row at 187,500 px holds the files from 2,499.
        await scroll(scroller, 187_500);
        expect(plant(2499)).not.toBeNull();
        expect(plant(0)).toBeNull();
        expect(cards().length).toBeLessThan(80);
    });

    it("follows a change of the number of columns", async () => {
        const { scroller } = await many();
        await scroll(scroller, 187_500);
        columns = 2;
        await layout();
        await layout();
        // The file that was at the top is still there: its row is now at 375,000 px.
        expect(plant(2499)).not.toBeNull();
        expect(plant(1249)).toBeNull();
        expect(scroller.scrollTop).toBe(375_000);
    });

    it("keeps the place after a new picture came", async () => {
        const { world, scroller } = await many();
        // Only the picture of one file of the middle comes, and only when the test says so.
        let answer: ((picture: string) => void) | undefined;
        vi.mocked(world.api.artifactPreview).mockImplementation(async (...asked: unknown[]) => {
            if (!String(asked[1]).endsWith("plant 2499.html")) return null;
            return new Promise<string>((done) => (answer = done));
        });
        await scroll(scroller, 187_500);
        await vi.waitFor(() => expect(answer).toBeDefined());
        const before = [...cards()].map((one) => one.getAttribute("aria-label"));
        answer!("data:image/png;base64,CCCC");
        await vi.waitFor(() =>
            expect(plant(2499)!.querySelector("img")).toHaveAttribute(
                "src",
                "data:image/png;base64,CCCC",
            ),
        );
        expect(scroller.scrollTop).toBe(187_500);
        expect([...cards()].map((one) => one.getAttribute("aria-label"))).toEqual(before);
    });

    it("keeps the place while it is hidden behind another tab", async () => {
        const { scroller } = await many();
        await scroll(scroller, 187_500);
        height = 0;
        await layout();
        expect(plant(2499)).not.toBeNull();
        // Some browsers lose the place of a part that was hidden.
        scroller.scrollTop = 0;
        height = 800;
        await layout();
        expect(scroller.scrollTop).toBe(187_500);
        expect(plant(2499)).not.toBeNull();
    });

    it("reaches the next card with Tab, and keeps the keys in the list", async () => {
        const { scroller } = await many();
        await scroll(scroller, 3000);
        // The last card that is on the screen has a next one in the page.
        const edge = plant(50)!;
        edge.focus();
        expect(plant(51)).not.toBeNull();
        // The arrow keys scroll the list, until the card with the focus leaves the page.
        await scroll(scroller, 30_000);
        await vi.waitFor(() => expect(document.activeElement).toBe(plant(399)));
    });

    it("goes back to the top for a filter", async () => {
        const { scroller } = await many();
        await scroll(scroller, 187_500);
        await fireEvent.input(screen.getByPlaceholderText("Filter by name or folder"), {
            target: { value: "plant" },
        });
        await tick();
        expect(scroller.scrollTop).toBe(0);
        expect(plant(0)).not.toBeNull();
    });

    it("does not build the list again for one new picture", async () => {
        const api = new FakeApi();
        vi.spyOn(api, "listArtifacts").mockResolvedValue(beds(20));
        vi.spyOn(api, "artifactPreview").mockResolvedValue("picture:one");
        const show = vi.spyOn(LibraryFolders, "show");
        const rows = vi.spyOn(LibraryFolders, "rows");
        const manager = new LibraryManager(api, FakeApi.REPO_ID);
        const stops = [manager.shown.subscribe(() => {}), manager.rows.subscribe(() => {})];
        await manager.load();
        show.mockClear();
        rows.mockClear();
        const path = "Garden/Bed 0/plant 0.html";
        manager.wanted(path);
        await vi.waitFor(() =>
            expect((get(manager.shown)[0] as ArtifactItem).preview).toBe("picture:one"),
        );
        await manager.load();
        expect(show).not.toHaveBeenCalled();
        expect(rows).not.toHaveBeenCalled();
        stops.forEach((stop) => stop());
    });

    it("counts the files of 500 folders in one pass", () => {
        const files = beds(5000, 500);
        const start = performance.now();
        const rows = LibraryFolders.rows(files);
        const took = performance.now() - start;
        expect(rows.find((row) => row.entry.path === "Garden")?.count).toBe(5000);
        expect(rows.find((row) => row.entry.path === "Garden/Bed 7")?.count).toBe(10);
        expect(took).toBeLessThan(100);
    });
});
