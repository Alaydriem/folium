import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { World } from "../shell/world";
import Harness from "./Harness.svelte";

describe("sync tab", () => {
    it("asks about the deletions and about the note that changed twice", async () => {
        const world = new World();
        world.api.setSyncState("sample", {
            kind: "NeedsYou",
            author_missing: false,
            deletions: { incoming: false, count: 25, still_on_disk: 0, folders: [], rule: null },
            conflicts: [
                {
                    path: "Garden/Water plan.md",
                    other_path: "Garden/Water plan (from Phone).md",
                    mine: { device: "Desk", at_ms: 0, text: "Start, then water the herbs" },
                    other: { device: "Phone", at_ms: 0, text: "Start, then cover the beds" },
                },
            ],
        });
        const answer = vi.spyOn(world.api, "answerDeletions");
        const conflict = vi.spyOn(world.api, "answerConflict");
        render(Harness, { props: { services: world.services } });

        expect(
            await screen.findByRole("heading", { name: "This sync would remove 25 files" }),
        ).toBeVisible();
        expect(
            screen.getByRole("heading", { name: "Water plan changed in two places" }),
        ).toBeVisible();
        expect(answer).not.toHaveBeenCalled();

        await fireEvent.click(screen.getByRole("button", { name: "Keep both lines" }));
        expect(conflict).toHaveBeenCalledWith("sample", "Garden/Water plan.md", "Both");
    });

    it("shows deleted files first and then the syncs", async () => {
        const world = new World();
        await world.api.deleteEntry(
            "sample",
            (await world.api.listTree("sample")).find((row) => row.kind === "Note")!.path,
        );
        render(Harness, { props: { services: world.services, history: true } });
        await screen.findByRole("button", { name: "Bring back" });
        const headings = screen.getAllByRole("heading").map((h) => h.textContent);
        expect(headings.indexOf("Deleted files")).toBeLessThan(headings.indexOf("Syncs"));
        expect(screen.getByText(/Update 2 files from Phone/)).toBeVisible();
        expect(screen.getByText(/, \d+ days left/)).toBeVisible();
    });

    it("names its repo when there is more than one, also offline", async () => {
        const world = new World();
        world.api.setSyncState("sample", { kind: "Offline", at_ms: null, unsent: 1 });
        await world.services.repos.load();
        render(Harness, { props: { services: world.services } });
        await screen.findByRole("heading", { name: "Offline" });
        expect(screen.queryByText("Sample notes")).toBeNull();

        await world.api.addRepo({ kind: "Open", root: "C:/samples/work", sync: false });
        await world.services.repos.load();

        expect(await screen.findByText("Sample notes")).toBeVisible();
        expect(screen.getByRole("heading", { name: "Offline" })).toBeVisible();
    });
});
