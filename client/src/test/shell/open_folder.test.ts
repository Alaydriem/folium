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
            name: "Keep this repo in sync",
        });
        expect(sync).toBeChecked();
        expect(sync).toHaveAccessibleDescription(
            "Folium commits and pushes every changed file in this repo.",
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

    it("adds a folder with no remote at once, with sync off", async () => {
        await show();
        await waitFor(() => expect(added()).toBeDefined());
        expect(added()?.settings.sync_on).toBe(false);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
});
