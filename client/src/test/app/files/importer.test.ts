import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { DroppedFiles } from "../../../js/app/files/DroppedFiles";
import { FileImporter } from "../../../js/app/files/FileImporter";
import { ImportLimits } from "../../../js/app/files/ImportLimits";
import type { IncomingFile } from "../../../js/app/files/IncomingFile";
import type { ToastAction } from "../../../js/app/overlay/ToastAction";
import { FakeApi } from "../../fake_api";
import { World } from "../../shell/world";

const REPO = FakeApi.REPO_ID;

describe("file importer", () => {
    let world: World;
    let importer: FileImporter;
    let show: MockInstance<(message: string, action?: ToastAction) => void>;
    let ask: MockInstance;

    const file = (name: string) => new File([name], name);
    const broken = (name: string) =>
        Object.assign(file(name), { arrayBuffer: () => Promise.reject(new Error(name)) });
    const sized = (name: string, size: number) => {
        const made = file(name);
        Object.defineProperty(made, "size", { value: size });
        return made;
    };
    const loose = (...files: File[]) => DroppedFiles.of(files);
    const message = () => show.mock.lastCall?.[0];
    const undo = () => show.mock.lastCall![1]!.run();

    beforeEach(async () => {
        await World.clear();
        world = new World();
        importer = world.services.importer;
        show = vi.spyOn(world.services.overlays.toast, "show").mockImplementation(() => {});
        ask = vi.spyOn(world.services.overlays.confirm, "ask").mockResolvedValue(true);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("says what was added", async () => {
        expect(await importer.toFolder(REPO, "Pots", loose(file("plan.html")))).toEqual([
            "Pots/plan.html",
        ]);
        expect(message()).toBe("Added plan.html");

        await importer.toFolder(REPO, null, loose(...["a", "b", "c", "d"].map(file)));
        expect(message()).toBe("Added 4 files");
    });

    it("puts a dropped folder in one new folder, under the name that it got", async () => {
        const create = vi.spyOn(world.api, "addFolder").mockResolvedValue("Pots/Site 2");
        const root = { name: "Site" };
        const files: IncomingFile[] = [
            { file: file("index.html"), root, within: [] },
            { file: file("leaf.png"), root, within: ["img"] },
        ];

        const paths = await importer.toFolder(REPO, "Pots", files);

        expect(create).toHaveBeenCalledExactlyOnceWith(REPO, "Pots", "Site");
        expect(paths).toEqual(["Pots/Site 2/index.html", "Pots/Site 2/img/leaf.png"]);
    });

    it("takes back each file, and a dropped folder as a whole", async () => {
        const remove = vi.spyOn(world.api, "deleteEntry").mockResolvedValue({} as never);
        const root = { name: "Site" };
        await importer.toFolder(REPO, null, [
            { file: file("a.md"), root, within: [] },
            { file: file("b.md"), root, within: ["in"] },
            ...loose(file("c.md")),
        ]);

        undo();

        await vi.waitFor(() => expect(remove).toHaveBeenCalledTimes(2));
        expect(remove.mock.calls.map(([, path]) => path)).toEqual(["Site", "c.md"]);
    });

    it("takes nothing back when an open note cannot be saved", async () => {
        const remove = vi.spyOn(world.api, "deleteEntry");
        await importer.toFolder(REPO, null, loose(file("a.md")));
        world.services.flushes.register(
            () => ({ tabId: "1", repoId: REPO, path: "a.md" }),
            () => Promise.reject(new Error("disk")),
        );

        undo();

        await vi.waitFor(() => expect(message()).toBe("Could not save. Nothing was changed."));
        expect(remove).not.toHaveBeenCalled();
    });

    it("asks before a file of more than 50 MB", async () => {
        const add = vi.spyOn(world.api, "addFile");
        await importer.toFolder(REPO, null, loose(sized("a.zip", ImportLimits.ASK_SIZE)));
        expect(ask).not.toHaveBeenCalled();
        expect(add).toHaveBeenCalledTimes(1);

        ask.mockResolvedValue(false);
        const large = sized("b.zip", ImportLimits.ASK_SIZE + 1);
        const paths = await importer.toFolder(REPO, null, loose(large, file("c.md")));

        expect(ask).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ action: "Add", cancel: "Leave it out" }),
        );
        expect(paths).toEqual(["c.md"]);
        expect(message()).toBe("Added c.md");
    });

    it("refuses a file of more than 200 MB and does not read it", async () => {
        const largest = sized("song.wav", ImportLimits.LARGEST);
        expect(await importer.toFolder(REPO, null, loose(largest))).toEqual(["song.wav"]);
        ask.mockClear();
        const large = sized("film.mp4", ImportLimits.LARGEST + 1);
        const read = vi.spyOn(large, "arrayBuffer");

        const paths = await importer.toFolder(REPO, null, loose(large));

        expect(paths).toEqual([]);
        expect(read).not.toHaveBeenCalled();
        expect(ask).not.toHaveBeenCalled();
        expect(message()).toContain("Copy a file over 200 MB into the notebook folder.");
    });

    it("asks one time for more than 200 files", async () => {
        const many = (count: number) =>
            loose(...Array.from({ length: count }, (_, at) => file(`${at}.md`)));
        await importer.toFolder(REPO, "A", many(200));
        expect(ask).not.toHaveBeenCalled();

        ask.mockResolvedValue(false);
        const paths = await importer.toFolder(REPO, "B", many(201));

        expect(ask).toHaveBeenCalledTimes(1);
        expect(paths).toEqual([]);
    });

    it("adds the others when some cannot be read, and logs no name", async () => {
        const files = [file("a.md"), broken("b.md"), file("c.md"), broken("d.md"), file("e.md")];

        const paths = await importer.toFolder(REPO, null, loose(...files));

        expect(paths).toEqual(["a.md", "c.md", "e.md"]);
        expect(message()).toBe("2 of 5 files were not added.");
        expect(warn).toHaveBeenCalledWith(expect.any(String), { repo_id: REPO, count: 2 });
    });

    it("shows how far it is after one second", async () => {
        vi.useFakeTimers();
        const quick = (name: string) =>
            Object.assign(file(name), { arrayBuffer: async () => new ArrayBuffer(1) });
        const slow = Object.assign(file("slow.md"), {
            arrayBuffer: () =>
                new Promise((done) => setTimeout(() => done(new ArrayBuffer(1)), 5000)),
        }) as File;
        const files = Array.from({ length: 40 }, (_, at) => quick(`${at}.md`));
        files[11] = slow;

        const added = importer.toFolder(REPO, null, loose(...files));
        await vi.advanceTimersByTimeAsync(900);
        expect(show).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(200);
        expect(message()).toBe("Adding 12 of 40");

        await vi.advanceTimersByTimeAsync(5000);
        await added;
        expect(message()).toBe("Added 40 files");
    });

    it("keeps a page and a note beside the note, and the rest with the attachments", async () => {
        const names = ["leaf.png", "a.pdf", "page.html", "b.md"];

        const links = await importer.toNote(REPO, "Pots/Old/Clay.md", names.map(file));

        expect(links).toEqual([
            {
                path: "Pots/Old/.attachments/Clay.md/leaf.png",
                insert: "![leaf](.attachments/Clay.md/leaf.png)",
                embeds: true,
            },
            {
                path: "Pots/Old/.attachments/Clay.md/a.pdf",
                insert: "[a.pdf](.attachments/Clay.md/a.pdf)",
                embeds: false,
            },
            { path: "Pots/Old/page.html", insert: "![page](page.html)", embeds: true },
            { path: "Pots/Old/b.md", insert: "[b.md](b.md)", embeds: false },
        ]);
    });

    it("gives no link for a file that was not saved", async () => {
        const links = await importer.toNote(REPO, "Clay.md", [broken("a.png"), file("b.png")]);

        expect(links.map((link) => link.insert)).toEqual(["![b](.attachments/Clay.md/b.png)"]);
        expect(message()).toBe("1 of 2 files were not added.");
    });
});
