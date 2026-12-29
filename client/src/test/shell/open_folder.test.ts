import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import { open } from "@tauri-apps/plugin-dialog";
import AppShell from "../../components/shell/AppShell.svelte";
import { World } from "./world";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const ROOT = "C:/samples/book";

describe("open a folder", () => {
    let world: World;

    const show = async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.tabs.open({ kind: "repos", repoId: "" });
        await fireEvent.click(await screen.findByRole("button", { name: "Open a folder" }));
    };
    const dialog = () => screen.findByRole("dialog", { name: "Open a folder" });
    const added = () => get(world.services.repos.repos).find((repo) => repo.root === ROOT);
    const press = async (name: string) =>
        fireEvent.click(within(await dialog()).getByRole("button", { name }));

    beforeEach(async () => {
        await World.clear();
        world = new World();
        vi.mocked(open).mockResolvedValue(ROOT);
    });

    it("says that sync is on, and adds nothing before the person confirms", async () => {
        world.api.remotes.add(ROOT);
        const add = vi.spyOn(world.api, "addRepo");
        await show();
        const sync = within(await dialog()).getByRole("switch", {
            name: "Keep this notebook in sync",
        });
        expect(sync).toBeChecked();
        expect(sync).toHaveAccessibleDescription(
            "Folium sends and receives every changed file in this notebook.",
        );
        expect(add).not.toHaveBeenCalled();

        await press("Add");

        await waitFor(() => expect(added()?.settings.sync_on).toBe(true));
    });

    it("keeps sync off when the switch is turned off", async () => {
        world.api.remotes.add(ROOT);
        await show();
        await fireEvent.click(within(await dialog()).getByRole("switch"));
        await press("Add");

        await waitFor(() => expect(added()).toBeDefined());
        expect(added()?.settings.sync_on).toBe(false);
    });

    it("asks for the name before it adds a folder that will sync", async () => {
        world.api.remotes.add(ROOT);
        world.api.identity = { name: null, email: null };
        const add = vi.spyOn(world.api, "addRepo");
        await show();
        await press("Add");
        await screen.findByRole("heading", { name: "Your name and email address" });
        expect(add).not.toHaveBeenCalled();
        await press("Not now");

        await waitFor(() => expect(added()?.settings.sync_on).toBe(true));
    });

    it("adds a folder with no remote at once, and keeps its versions", async () => {
        await show();
        await waitFor(() => expect(added()).toBeDefined());
        expect(added()?.settings.sync_on).toBe(true);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    const plainTitle = "This folder has no history yet.";
    const larger = "This folder is part of a larger git folder. Open that folder instead.";

    it("asks before it adds git to a folder, and then adds it", async () => {
        world.api.plainFolders.add(ROOT);
        const add = vi.spyOn(world.api, "addRepo");
        await show();
        const asked = within(await dialog());
        asked.getByRole("heading", { name: plainTitle });
        asked.getByText(
            "Folium adds a hidden folder named .git and keeps versions there. " +
                "It changes none of your files.",
        );
        expect(add).not.toHaveBeenCalled();

        await press("Use this folder");

        await waitFor(() => expect(added()).toBeDefined());
        expect(add).toHaveBeenCalledWith({ kind: "Open", root: ROOT, sync: false, make: true });
    });

    it("does not take a folder that is part of a larger git folder", async () => {
        world.api.plainFolders.add(ROOT);
        world.api.insideFolders.add(ROOT);
        const add = vi.spyOn(world.api, "addRepo");
        await show();
        const asked = within(await dialog());

        asked.getByText(larger);

        expect(asked.queryByRole("button", { name: "Use this folder" })).toBeNull();
        expect(asked.queryByRole("button", { name: "Add" })).toBeNull();
        await press("Cancel");
        expect(add).not.toHaveBeenCalled();
    });
});
