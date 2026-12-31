import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it } from "vitest";
import FileTree from "../../components/shell/FileTree.svelte";
import { FileActions } from "../../js/app/FileActions";
import { MenuBuilder } from "../../js/app/MenuBuilder";
import { Menu } from "../../js/app/overlay/Menu";
import { FakeApi } from "../fake_api";
import { World } from "./world";

const REPO = FakeApi.REPO_ID;

describe("hidden folders in the file list", () => {
    let world: World;

    const own = ["Beds", "Drafts", "Exports", "Tulips", "old", "Zulu"];
    // The rows of this test and the lines between them, from the top.
    const rows = () =>
        [...document.querySelectorAll<HTMLElement>("[data-path]")]
            .sort(
                (a, b) =>
                    parseInt(a.parentElement!.style.top) - parseInt(b.parentElement!.style.top),
            )
            .map((row) => row.getAttribute("aria-label") ?? row.querySelector("span")!.textContent!)
            .filter((name) => own.includes(name) || /hidden/.test(name));
    const row = (name: string) => screen.getByRole("treeitem", { name });
    const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    const pick = async (path: string, label: string) => {
        const entry = get(world.services.tree.trees)[REPO].entries.find(
            (one) => one.path === path,
        )!;
        const item = new MenuBuilder(world.services)
            .entry(REPO, entry)
            .filter(Menu.isItem)
            .find((one) => one.label === label)!;
        item.pick!(item);
    };

    beforeEach(async () => {
        await World.clear();
        world = new World();
        for (const path of ["Beds/Tulips.md", "Drafts/old.md", "Exports/raw.md", "Zulu.md"]) {
            world.api.changeOnDisk(REPO, path, "");
        }
        await world.services.tree.start();
        await world.services.looks.start();
        await world.services.repos.start();
        await world.services.tree.load(REPO);
        await world.services.looks.load(REPO);
        render(FileTree, { props: { services: world.services, repoId: REPO } });
    });

    it("leave the list for one line, which shows them dimmed", async () => {
        await pick("Beds", "Hide from the list");
        await pick("Drafts", "Hide from the list");
        await waitFor(() => expect(rows()).toEqual(["Exports", "2 folders hidden", "Zulu"]));

        await press("Show 2 folders");
        expect(rows()).toEqual(["Exports", "Beds", "Drafts", "2 hidden folders", "Zulu"]);
        expect(row("Beds")).toHaveClass("veiled");
        expect(row("Exports")).not.toHaveClass("veiled");

        await press("Hide 2 folders");
        expect(rows()).toEqual(["Exports", "2 folders hidden", "Zulu"]);
    });

    it("come back with Undo and with the menu", async () => {
        await pick("Beds", "Hide from the list");
        await waitFor(() => expect(rows()).toContain("1 folder hidden"));
        // The message of an earlier test can still be there.
        await fireEvent.click(screen.getAllByRole("button", { name: "Undo" }).at(-1)!);
        await waitFor(() => expect(rows()).toEqual(["Beds", "Drafts", "Exports", "Zulu"]));

        await pick("Beds", "Hide from the list");
        await waitFor(() => expect(rows()).toContain("1 folder hidden"));
        await press("Show 1 folder");
        await pick("Beds", "Show in the list");
        await waitFor(() => expect(rows()).toEqual(["Beds", "Drafts", "Exports", "Zulu"]));
        expect(row("Beds")).not.toHaveClass("veiled");
    });

    it("show for a command that leads to a file in them, and leave when hidden again", async () => {
        await world.services.looks.setHidden(REPO, "Drafts", true);
        await waitFor(() => expect(rows()).toContain("1 folder hidden"));

        world.services.tree.expandTo(REPO, "Drafts/old.md");
        await waitFor(() => expect(rows()).toContain("old"));
        expect(row("old")).toHaveClass("veiled");

        await new FileActions(world.services).setHidden(REPO, "Drafts", true);
        await waitFor(() => expect(rows()).toEqual(["Beds", "Exports", "1 folder hidden", "Zulu"]));
    });

    it("have their line in the folder that they are in", async () => {
        world.api.changeOnDisk(REPO, "Beds/old/x.md", "");
        await world.services.looks.setHidden(REPO, "Beds/old", true);
        await world.services.tree.load(REPO);
        await waitFor(() => expect(rows()).toEqual(["Beds", "Drafts", "Exports", "Zulu"]));

        world.services.tree.toggle(REPO, "Beds", true);

        await waitFor(() =>
            expect(rows()).toEqual([
                "Beds",
                "1 folder hidden",
                "Tulips",
                "Drafts",
                "Exports",
                "Zulu",
            ]),
        );
    });

    it("stay shown for now under a new name", async () => {
        await world.services.looks.setHidden(REPO, "Drafts", true);
        await waitFor(() => expect(rows()).toContain("1 folder hidden"));
        await press("Show 1 folder");

        await world.services.tree.relocate(REPO, "Drafts", "Exports/old", []);
        world.services.tree.toggle(REPO, "Exports", true);

        await waitFor(() =>
            expect(rows()).toEqual(["Beds", "Exports", "old", "1 hidden folder", "Zulu"]),
        );
        expect(row("old")).toHaveClass("veiled");
    });
});
