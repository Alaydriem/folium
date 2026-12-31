import { describe, expect, it } from "vitest";
import { FolderCut } from "../../js/app/files/FolderCut";
import { FolderInView } from "../../js/app/files/FolderInView";
import { TreeManager } from "../../js/app/TreeManager";
import { PlantedEntries } from "./planted_entries";

describe("the folder at the top of the view", () => {
    const paths = [
        "Projects/plan.md",
        "Projects/Photos/a.md",
        "Projects/Photos/old/",
        "Projects/Photos/b.md",
        "Projects/Photos/c.md",
        "Projects/Shed/",
        "top.md",
    ];
    const entries = PlantedEntries.of(paths);
    const lines = TreeManager.lines(entries, ["Projects", "Projects/Photos"]);
    const rows = FolderCut.rows(PlantedEntries.asPlanted(entries, lines), new Set(), null);
    const at = (path: string) =>
        rows.findIndex((row) => "line" in row && row.line.entry.path === path);

    it("names the folder of a file and the folders above it", () => {
        expect(FolderInView.of(rows, at("Projects/Photos/a.md"))).toEqual({
            path: "Projects/Photos",
            above: ["Projects"],
            at: 1,
            files: 3,
        });
    });

    it("counts files only", () => {
        expect(FolderInView.of(rows, at("Projects/Photos/old"))?.at).toBe(2);
        expect(FolderInView.of(rows, at("Projects/Photos/b.md"))?.at).toBe(2);
    });

    it("gives the parent for a folder row at the top", () => {
        expect(FolderInView.of(rows, at("Projects/Shed"))?.path).toBe("Projects");
        expect(FolderInView.of(rows, at("Projects/Photos"))).toMatchObject({
            path: "Projects",
            above: [],
        });
    });

    it("has nothing at the top of the notebook, before it and past its end", () => {
        expect(FolderInView.of(rows, at("Projects"))).toBeNull();
        expect(FolderInView.of(rows, at("top.md"))).toBeNull();
        expect(FolderInView.of(rows, -2)).toBeNull();
        expect(FolderInView.of(rows, rows.length)).toBeNull();
    });

    it("counts the files that a cut folder does not show", () => {
        const beds = PlantedEntries.of(PlantedEntries.beds("Beds", 30));
        const cut = FolderCut.rows(TreeManager.lines(beds, ["Beds"]), new Set(), null);

        expect(FolderInView.of(cut, 3)).toMatchObject({ at: 3, files: 30 });
        expect(FolderInView.of(cut, 7)).toMatchObject({ path: "Beds", at: 7, files: 30 });
    });
});
