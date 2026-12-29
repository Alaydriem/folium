import { get } from "svelte/store";
import { describe, expect, it, vi } from "vitest";
import { LibraryManager } from "../../js/app/LibraryManager";
import { FakeApi } from "../fake_api";
import type { ArtifactItem } from "../../js/bindings";

async function library(): Promise<{ api: FakeApi; manager: LibraryManager }> {
    const api = new FakeApi();
    const at = (path: string, modified_ms: number) => ({
        path,
        name: path.slice(path.lastIndexOf("/") + 1),
        kind: path.endsWith(".png") ? ("Image" as const) : ("Artifact" as const),
        modified_ms,
        preview: null,
        waits: false,
    });
    const files = [
        at("Garden/Plan.html", 1),
        at("Garden/Beds/Map.html", 3),
        at("Clock.html", 2),
        at("Garden/.attachments/rose.png", 4),
    ];
    // The search reads the files of the repo, not the list.
    files.forEach(({ path }) => api.changeOnDisk(FakeApi.REPO_ID, path, ""));
    vi.spyOn(api, "listArtifacts").mockResolvedValue(files);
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
        await manager.search("béds");
        expect(names(manager)).toEqual(["Map.html"]);
        await manager.search("attach");
        expect(names(manager)).toEqual(["rose.png"]);
        void manager.search("");
        expect(names(manager)).toHaveLength(4);
        manager.showKind("Image");
        expect(names(manager)).toEqual(["rose.png"]);
        manager.showKind("all");
        manager.showFolder("Garden");
        expect(names(manager)).toEqual(["Map.html", "Plan.html"]);
        manager.showFolder(".attachments");
        expect(names(manager)).toEqual(["rose.png"]);
    });

    it("finds a new file while the words stay", async () => {
        const { api, manager } = await library();
        await manager.search("map");
        const before = await api.listArtifacts(FakeApi.REPO_ID);
        const added = { ...before[1], path: "Bed map.html", name: "Bed map.html" };
        api.changeOnDisk(FakeApi.REPO_ID, added.path, "");
        vi.mocked(api.listArtifacts).mockResolvedValue([...before, added]);

        await manager.changed([added.path]);

        expect(names(manager)).toEqual(["Bed map.html", "Map.html"]);
        manager.cleanup();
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
            expect(
                (get(manager.shown) as ArtifactItem[]).find((item) => item.path === "Clock.html")
                    ?.preview,
            ).toBe("picture:clock"),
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

describe("the pictures of the pages, when the list is read again", () => {
    const page = (modified_ms: number): ArtifactItem => ({
        path: "Clock.html",
        name: "Clock.html",
        kind: "Artifact",
        modified_ms,
        preview: null,
        waits: false,
    });
    const preview = (manager: LibraryManager) => (get(manager.shown) as ArtifactItem[])[0].preview;

    async function shown(): Promise<{ api: FakeApi; manager: LibraryManager }> {
        const api = new FakeApi();
        vi.spyOn(api, "listArtifacts").mockResolvedValue([page(1)]);
        vi.spyOn(api, "artifactPreview").mockResolvedValue("picture:first");
        const manager = new LibraryManager(api, FakeApi.REPO_ID);
        await manager.load();
        manager.wanted("Clock.html");
        await vi.waitFor(() => expect(preview(manager)).toBe("picture:first"));
        return { api, manager };
    }

    // Such a list was read before the picture was kept.
    it("keeps the picture of a file that did not change, in a list with none", async () => {
        const { manager } = await shown();
        await manager.changed([".folium/look.json"]);
        expect(preview(manager)).toBe("picture:first");
    });

    it("drops the picture of a file that changed", async () => {
        const { api, manager } = await shown();
        vi.mocked(api.listArtifacts).mockResolvedValue([page(2)]);
        await manager.changed(["Clock.html"]);
        expect(preview(manager)).toBeNull();
    });

    it("does not put an older list in place of a newer one", async () => {
        const { api, manager } = await shown();
        let answer = (_: ArtifactItem[]) => {};
        vi.mocked(api.listArtifacts)
            .mockImplementationOnce(() => new Promise((done) => (answer = done)))
            .mockResolvedValue([page(3)]);
        const older = manager.load();
        await manager.load();
        answer([page(2)]);
        await older;
        expect((get(manager.shown) as ArtifactItem[])[0].modified_ms).toBe(3);
    });

    it("takes the picture again of a file that changed while it was taken", async () => {
        const { api, manager } = await shown();
        const answers: ((address: string) => void)[] = [];
        vi.mocked(api.artifactPreview).mockImplementation(
            () => new Promise((done) => answers.push(done)),
        );
        vi.mocked(api.listArtifacts).mockResolvedValue([page(2)]);
        await manager.load();
        manager.wanted("Clock.html");
        vi.mocked(api.listArtifacts).mockResolvedValue([page(3)]);
        await manager.load();
        // The card asks while the picture of the older file is still on its way.
        manager.wanted("Clock.html");
        answers[0]("picture:second");
        await vi.waitFor(() => expect(answers).toHaveLength(2));
        expect(preview(manager)).toBeNull();
        answers[1]("picture:third");
        await vi.waitFor(() => expect(preview(manager)).toBe("picture:third"));
    });
});

describe("the pictures that are made ahead of the list", () => {
    const page = (path: string): ArtifactItem => ({
        path,
        name: path,
        kind: "Artifact",
        modified_ms: 5,
        preview: null,
        waits: false,
    });
    const told = (repo_id: string, modified_ms: number) => ({
        repo_id,
        path: "Clock.html",
        modified_ms,
        address: "picture:ahead",
    });
    const preview = (manager: LibraryManager) => (get(manager.shown) as ArtifactItem[])[0].preview;

    async function shown(): Promise<{ api: FakeApi; manager: LibraryManager }> {
        const api = new FakeApi();
        vi.spyOn(api, "listArtifacts").mockResolvedValue([page("Clock.html")]);
        const manager = new LibraryManager(api, FakeApi.REPO_ID);
        await manager.load();
        vi.mocked(api.listArtifacts).mockClear();
        return { api, manager };
    }

    it("sets the picture of the item, and does not read the list again", async () => {
        const { api, manager } = await shown();
        manager.taken(told(FakeApi.REPO_ID, 5));
        expect(preview(manager)).toBe("picture:ahead");
        expect(api.listArtifacts).not.toHaveBeenCalled();
    });

    it("changes nothing for a picture of an older file", async () => {
        const { manager } = await shown();
        manager.taken(told(FakeApi.REPO_ID, 4));
        expect(preview(manager)).toBeNull();
    });

    it("changes nothing for another repo", async () => {
        const { manager } = await shown();
        manager.taken(told("another repo", 5));
        expect(preview(manager)).toBeNull();
    });

    it("does not ask for the page of a card that left the screen before its turn", async () => {
        const api = new FakeApi();
        vi.spyOn(api, "listArtifacts").mockResolvedValue(["A.html", "B.html", "C.html"].map(page));
        const answers: ((address: string) => void)[] = [];
        const asked: unknown[] = [];
        vi.spyOn(api, "artifactPreview").mockImplementation((...args: unknown[]) => {
            asked.push(args[1]);
            return new Promise((done) => answers.push(done));
        });
        const manager = new LibraryManager(api, FakeApi.REPO_ID);
        await manager.load();
        manager.wanted("A.html");
        manager.wanted("B.html");
        manager.wanted("C.html");
        manager.unwanted("B.html");
        answers[0]("picture:a");
        await vi.waitFor(() => expect(answers).toHaveLength(2));
        expect(asked).toEqual(["A.html", "C.html"]);
        manager.cleanup();
    });
});
