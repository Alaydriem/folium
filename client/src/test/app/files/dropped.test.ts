import { describe, expect, it } from "vitest";
import { DroppedFiles } from "../../../js/app/files/DroppedFiles";
import { FakeDrop } from "./fake_drop";

describe("dropped files", () => {
    const names = async (drop: FakeDrop) =>
        (await DroppedFiles.read(drop.data)).map(({ file, within }) =>
            [...within, file?.name].join("/"),
        );

    it("reads all of a folder, though the browser gives 100 in one read", async () => {
        const files = Array.from({ length: 150 }, (_, at) => FakeDrop.file(`seed ${at}.md`));

        const read = await DroppedFiles.read(new FakeDrop(FakeDrop.folder("Seeds", files)).data);

        expect(read).toHaveLength(150);
        expect(read[149].root?.name).toBe("Seeds");
        expect(read[149].file?.name).toBe("seed 149.md");
    });

    it("leaves out names that start with a dot, and all that is inside them", async () => {
        const drop = new FakeDrop(
            FakeDrop.folder("Site", [
                FakeDrop.folder(".git", [FakeDrop.file("config")]),
                FakeDrop.file(".DS_Store"),
                FakeDrop.folder("img", [FakeDrop.file("leaf.png")]),
                FakeDrop.file("index.html"),
            ]),
            FakeDrop.file(".env"),
            FakeDrop.folder(".cache", [FakeDrop.file("page.html")]),
        );

        expect(await names(drop)).toEqual(["img/leaf.png", "index.html"]);
    });

    it("gives nothing for empty folders", async () => {
        const inside = FakeDrop.folder("Inside", []);

        expect(await names(new FakeDrop(FakeDrop.folder("Empty", [inside])))).toEqual([]);
    });

    it("keeps two dropped folders with one name apart", async () => {
        const drop = new FakeDrop(
            FakeDrop.folder("Site", [FakeDrop.file("a.md")]),
            FakeDrop.folder("Site", [FakeDrop.file("b.md")]),
        );

        const [a, b] = await DroppedFiles.read(drop.data);

        expect(a.root).not.toBe(b.root);
    });

    it("keeps a place for a file that the system does not give", async () => {
        const drop = new FakeDrop(
            FakeDrop.folder("Site", [FakeDrop.gone("a.md"), FakeDrop.file("b.md")]),
        );

        const read = await DroppedFiles.read(drop.data);

        expect(read.map((one) => one.file?.name ?? null)).toEqual([null, "b.md"]);
    });
});
