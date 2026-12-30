import { render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { FileActions } from "../../js/app/FileActions";
import { World } from "../shell/world";

const FILE = "Projects/Photos/photo 30.md";

describe("Open containing folder on a phone", () => {
    let world: World;
    let shed: string;

    beforeEach(async () => {
        await World.clear();
        // The window is as wide as a phone.
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get: () => 390,
        });
        world = new World(true);
        const other = await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/Shed",
            sync: false,
            make: false,
        });
        shed = other.id;
        for (let at = 10; at <= 40; at++) {
            world.api.changeOnDisk(shed, `Projects/Photos/photo ${at}.md`, "text");
        }
    });

    afterEach(() => {
        delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
        vi.restoreAllMocks();
    });

    const start = async () => {
        render(AppShell, { props: { services: world.services } });
        await screen.findByRole("button", { name: "Hide Shed" });
        await world.services.opened.toggle(shed, false);
    };

    // What the menu of an artifact asks for.
    const asked = () => new FileActions(world.services).openFolder(shed, FILE);

    const shows = async () => {
        const file = await screen.findByRole("treeitem", { name: "photo 30" });
        await waitFor(() => expect(file).toHaveAttribute("aria-selected", "true"));
        expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
        expect(get(world.services.tree.marked)).toMatchObject({ repoId: shed, path: FILE });
    };

    it("ends with the file marked and drawn", async () => {
        await start();
        await world.services.tree.load(shed);

        await asked();

        await shows();
    });

    it("does so for a file of a hidden notebook, which stays hidden", async () => {
        await start();
        await world.services.shown.toggle(shed);

        await asked();

        await shows();
        expect(screen.getByRole("button", { name: "Show Shed" })).toBeInTheDocument();
    });

    it("does so for a notebook that is not read yet", async () => {
        const read = vi.spyOn(world.api, "listTree");
        await start();
        read.mockClear();

        await asked();

        await shows();
        expect(read).toHaveBeenCalledWith(shed);
    });
});
