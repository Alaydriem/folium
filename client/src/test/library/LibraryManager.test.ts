import { get } from "svelte/store";
import { describe, expect, it, vi } from "vitest";
import { LibraryManager } from "../../js/app/LibraryManager";
import { FakeApi } from "../fake_api";

async function library(): Promise<{ api: FakeApi; manager: LibraryManager }> {
    const api = new FakeApi();
    const at = (path: string, modified_ms: number) => ({
        path,
        name: path.slice(path.lastIndexOf("/") + 1),
        kind: path.endsWith(".png") ? ("Image" as const) : ("Artifact" as const),
        modified_ms,
        preview: null,
    });
    vi.spyOn(api, "listArtifacts").mockResolvedValue([
        at("Garden/Plan.html", 1),
        at("Garden/Beds/Map.html", 3),
        at("Clock.html", 2),
        at("Garden/.attachments/rose.png", 4),
    ]);
    const manager = new LibraryManager(api, FakeApi.REPO_ID);
    await manager.load();
    return { api, manager };
}

const names = (manager: LibraryManager) => get(manager.shown).map((item) => item.name);

describe("library", () => {
    it("sorts by last change, or by name", async () => {
        const { manager } = await library();
        expect(names(manager)).toEqual(["rose.png", "Map.html", "Clock.html", "Plan.html"]);
        manager.sortBy("name");
        expect(names(manager)).toEqual(["Clock.html", "Map.html", "Plan.html", "rose.png"]);
    });

    it("filters by name or folder text, by kind and by folder", async () => {
        const { manager } = await library();
        manager.search("béds");
        expect(names(manager)).toEqual(["Map.html"]);
        manager.search("attach");
        expect(names(manager)).toEqual(["rose.png"]);
        manager.search("");
        manager.showKind("Image");
        expect(names(manager)).toEqual(["rose.png"]);
        manager.showKind("all");
        manager.showFolder("Garden");
        expect(names(manager)).toEqual(["Map.html", "Plan.html"]);
        manager.showFolder(".attachments");
        expect(names(manager)).toEqual(["rose.png"]);
    });

    it("lists the folders with their counts, and attachments last", async () => {
        const { manager } = await library();
        const rows = get(manager.rows).map((row) => `${row.depth} ${row.label} ${row.count}`);
        expect(rows).toEqual([
            "0 All artifacts 4",
            "0 Garden 2",
            "1 Beds 1",
            "2 Map 0",
            "1 Plan 0",
            "0 Clock 0",
            "0 Attachments 1",
            "1 rose 0",
        ]);
    });

    it("takes the picture of a page only when asked, and keeps it", async () => {
        const { api, manager } = await library();
        const taken = vi.spyOn(api, "artifactPreview").mockResolvedValue("picture:clock");
        expect(taken).not.toHaveBeenCalled();
        manager.wanted("Clock.html");
        await vi.waitFor(() =>
            expect(get(manager.shown).find((item) => item.path === "Clock.html")?.preview).toBe(
                "picture:clock",
            ),
        );
        expect(taken).toHaveBeenCalledTimes(1);
        manager.cleanup();
    });

    it("reads the list again when a file that is not a note changes", async () => {
        const { api, manager } = await library();
        const list = vi.mocked(api.listArtifacts);
        list.mockClear();
        await manager.changed(["Garden/Notes.md"]);
        expect(list).not.toHaveBeenCalled();
        await manager.changed(["Garden/Plan.html"]);
        expect(list).toHaveBeenCalledTimes(1);
    });
});
