import { describe, expect, it } from "vitest";
import type { TreeLine } from "../../components/shell/TreeLine";
import { FolderCut } from "../../js/app/files/FolderCut";
import type { FolderRow } from "../../js/app/files/FolderRow";
import { TreeManager } from "../../js/app/TreeManager";
import { PlantedEntries } from "./planted_entries";

describe("the cut of a big folder", () => {
    const none = new Set<string>();
    const lines = (paths: string[], open: string[]): TreeLine[] =>
        TreeManager.lines(PlantedEntries.of(paths), open);
    const shown = (rows: FolderRow[]) =>
        rows.map((row) =>
            "more" in row ? `more ${row.more}` : "line" in row ? row.line.entry.path : "",
        );

    it("shows all of 20 files", () => {
        const rows = FolderCut.rows(lines(PlantedEntries.beds("Beds", 20), ["Beds"]), none, null);

        expect(rows).toHaveLength(21);
        expect(rows.every((row) => "line" in row)).toBe(true);
    });

    it("shows 6 of 21 files, then one row for the other 15", () => {
        const rows = FolderCut.rows(lines(PlantedEntries.beds("Beds", 21), ["Beds"]), none, null);

        expect(shown(rows)).toEqual(["Beds", ...PlantedEntries.beds("Beds", 6), "more 15"]);
        expect(rows.at(-1)).toEqual({ more: 15, folder: "Beds", depth: 1 });
    });

    it("shows every subfolder, wherever it stands between the files", () => {
        const files = PlantedEntries.beds("Beds", 21);
        const all = [files[0], "Beds/early/", ...files.slice(1, 10), "Beds/middle/"];
        all.push(...files.slice(10), "Beds/late/");

        const mixed = PlantedEntries.asPlanted(PlantedEntries.of(all), lines(all, ["Beds"]));
        const rows = FolderCut.rows(mixed, none, null);

        expect(shown(rows)).toEqual([
            "Beds",
            files[0],
            "Beds/early",
            ...files.slice(1, 6),
            "more 15",
            "Beds/middle",
            "Beds/late",
        ]);
    });

    it("shows all files of the folder that holds the kept file", () => {
        const big = lines(PlantedEntries.beds("Beds", 21), ["Beds"]);

        expect(FolderCut.rows(big, none, "Beds/bed 19.md")).toHaveLength(22);
    });

    it("keeps the cut when the kept file is one of the first 6", () => {
        const big = lines(PlantedEntries.beds("Beds", 21), ["Beds"]);

        expect(FolderCut.rows(big, none, "Beds/bed 06.md")).toHaveLength(8);
        expect(FolderCut.rows(big, none, "Beds/bed 07.md")).toHaveLength(22);
    });

    it("shows all files of a folder that is asked for whole", () => {
        const big = lines(PlantedEntries.beds("Beds", 21), ["Beds"]);

        expect(FolderCut.rows(big, new Set(["Beds"]), null)).toHaveLength(22);
    });

    it("cuts a big folder in a big folder by itself", () => {
        const all = [...PlantedEntries.beds("Beds", 21), ...PlantedEntries.beds("Beds/north", 30)];

        const rows = FolderCut.rows(lines(all, ["Beds", "Beds/north"]), new Set(["Beds"]), null);

        expect(rows.filter((row) => "more" in row)).toEqual([
            { more: 24, folder: "Beds/north", depth: 2 },
        ]);
    });

    it("cuts the top of a notebook too", () => {
        const rows = FolderCut.rows(lines(PlantedEntries.beds("", 21), []), none, null);

        expect(rows).toHaveLength(7);
        expect(rows.at(-1)).toEqual({ more: 15, folder: "", depth: 0 });
    });
});
