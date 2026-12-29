import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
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

    it("asks for an email address in a field for one", async () => {
        const world = new World();
        world.api.setSyncState("sample", {
            kind: "NeedsYou",
            author_missing: true,
            deletions: null,
            conflicts: [],
        });
        render(Harness, { props: { services: world.services } });

        const email = await screen.findByRole("textbox", { name: "Email" });

        expect(email).toHaveAttribute("type", "email");
        expect(email).toHaveAttribute("inputmode", "email");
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

        await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/work",
            sync: false,
            make: false,
        });
        await world.services.repos.load();

        expect(await screen.findByText("Sample notes")).toBeVisible();
        expect(screen.getByRole("heading", { name: "Offline" })).toBeVisible();
    });
});

describe("the sync tab while all sync is off", () => {
    it("says that answers are kept, and runs no sync", async () => {
        const world = new World();
        const app = await world.api.getAppSettings();
        await world.api.setAppSettings({ ...app, sync_paused: true });
        await world.services.repos.load();
        world.api.setSyncState("sample", { kind: "Idle", at_ms: 1, local: false });
        render(Harness, { props: { services: world.services } });

        expect(await screen.findByRole("button", { name: "Sync now" })).toBeDisabled();
        expect(
            screen.getByText(
                "Sync of all notebooks is off on this device. " +
                    "Your answers are kept and sent when you turn it on again.",
            ),
        ).toBeVisible();
        expect(screen.getByRole("button", { name: "Open settings" })).toBeVisible();
    });
});

describe("the answer to the delete warning", () => {
    const REMOVE = "Remove them here too";
    const ANSWERS = ["Decide later", REMOVE, "Keep the files in this notebook"];
    const WORK = "Removing 61 files\u2026";

    function asked(): World {
        const world = new World();
        world.api.setSyncState("sample", {
            kind: "NeedsYou",
            author_missing: false,
            deletions: { incoming: true, count: 61, still_on_disk: 0, folders: [], rule: null },
            conflicts: [
                {
                    path: "Garden/Water plan.md",
                    other_path: "Garden/Water plan (from Phone).md",
                    mine: { device: "Desk", at_ms: 0, text: "Start, then water the herbs" },
                    other: { device: "Phone", at_ms: 0, text: "Start, then cover the beds" },
                },
            ],
        });
        return world;
    }

    // A call of the fake that stays open until the test ends it.
    function held() {
        let fail!: (reason: Error) => void;
        const promise = new Promise<never>((_resolve, reject) => (fail = reject));
        return { promise, fail };
    }

    const button = (name: string) => screen.getByRole("button", { name });

    it("shows what is being done in place of the buttons until the answer comes", async () => {
        const world = asked();
        const call = held();
        vi.spyOn(world.api, "answerDeletions").mockReturnValue(call.promise);
        render(Harness, { props: { services: world.services } });
        await screen.findByRole("button", { name: REMOVE });

        await fireEvent.click(button(REMOVE));

        expect(await screen.findByRole("progressbar", { name: WORK })).not.toHaveAttribute(
            "aria-valuenow",
        );
        expect(screen.getByRole("status")).toHaveTextContent(WORK);
        for (const name of ANSWERS) {
            expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
        }
    });

    it("takes the bar away and says why when the answer fails", async () => {
        const world = asked();
        const call = held();
        vi.spyOn(world.api, "answerDeletions").mockReturnValue(call.promise);
        render(Harness, { props: { services: world.services } });
        await screen.findByRole("button", { name: REMOVE });
        await fireEvent.click(button(REMOVE));
        await screen.findByRole("progressbar");

        call.fail(new Error("no"));

        expect(await screen.findByRole("alert")).toHaveTextContent("Could not send the answer.");
        await waitFor(() => expect(screen.queryByRole("progressbar")).not.toBeInTheDocument());
        expect(screen.getByRole("status").textContent).toBe("");
        for (const name of ANSWERS) expect(button(name)).toBeEnabled();
    });

    it("shows no bar for a later answer", async () => {
        const world = asked();
        const call = held();
        vi.spyOn(world.api, "answerDeletions").mockReturnValue(call.promise);
        render(Harness, { props: { services: world.services } });
        await screen.findByRole("button", { name: REMOVE });

        await fireEvent.click(button("Decide later"));

        for (const name of ANSWERS) expect(button(name)).toBeDisabled();
        expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    });

    it("only turns the buttons off while another action of the tab runs", async () => {
        const world = asked();
        const call = held();
        vi.spyOn(world.api, "answerConflict").mockReturnValue(call.promise);
        render(Harness, { props: { services: world.services } });
        await screen.findByRole("button", { name: REMOVE });

        await fireEvent.click(button("Keep both lines"));

        for (const name of ANSWERS) expect(button(name)).toBeDisabled();
        expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    });
});
