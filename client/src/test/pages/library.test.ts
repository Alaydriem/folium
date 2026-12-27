import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LibraryScreen from "../../components/screens/LibraryScreen.svelte";
import { World } from "../shell/world";
import Harness from "./Harness.svelte";

function link(from_path: string, to_path: string) {
    return { from_path, to_path, raw: "", start: 0, end: 0, sentence: "", choices: [] };
}

function open() {
    const world = new World();
    const at = (path: string, kind: "Artifact" | "Image", preview: string | null) => ({
        path,
        name: path.slice(path.lastIndexOf("/") + 1),
        kind,
        modified_ms: 1,
        preview,
    });
    vi.spyOn(world.api, "listArtifacts").mockResolvedValue([
        at("Beds/Bed map.html", "Artifact", "data:image/png;base64,AAAA"),
        at("Tools/Clock.html", "Artifact", null),
        at("Tools/Barrel.png", "Image", "data:image/png;base64,BBBB"),
    ]);
    vi.spyOn(world.api, "artifactPreview").mockResolvedValue(null);
    vi.spyOn(world.api, "noteLinks").mockImplementation(async (_, path) => ({
        outgoing: [],
        incoming: path.endsWith("Bed map.html")
            ? [link("Beds/North bed.md", path), link("Plan.md", path)]
            : [],
    }));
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

    it("says which notes use a file", async () => {
        open();
        expect(await screen.findByText("Used in North bed and 1 more")).toBeInTheDocument();
        expect(await screen.findAllByText("Not used in a note")).toHaveLength(2);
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
