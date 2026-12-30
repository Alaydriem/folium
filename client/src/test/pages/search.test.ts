import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GlyphPaths } from "../../components/look/parts/GlyphPaths";
import SearchScreen from "../../components/screens/SearchScreen.svelte";
import { TabState } from "../../components/shell/TabState";
import { Menu } from "../../js/app/overlay/Menu";
import { World } from "../shell/world";
import Harness from "./Harness.svelte";

describe("search panel", () => {
    beforeEach(() => World.clear());

    it("lists names first, then hits in text, and opens a hit", async () => {
        const world = new World();
        const hit = (title: string, named: boolean, excerpt: string) => ({
            repo_id: "sample",
            path: `Tools/${title}.md`,
            title,
            kind: "Note" as const,
            group: named ? ("Name" as const) : ("Text" as const),
            matches: named ? 0 : 3,
            excerpt,
            at: named ? null : 0,
            ranges: [] as [number, number][],
            modified_ms: 0,
            insert: null,
        });
        vi.spyOn(world.api, "search").mockResolvedValue({
            hits: [hit("Water plan", false, "Let the rain barrel work."), hit("Rain", true, "")],
            found: 2,
            matches: 1,
            notes: 1,
            notebooks: [],
            folders: [],
        });
        const opened = vi.spyOn(world.services.tabs, "open").mockResolvedValue(undefined as never);
        const onclose = vi.fn();
        await world.services.repos.start();
        render(Harness, {
            props: {
                services: world.services,
                screen: SearchScreen,
                props: { repoId: "sample", onclose },
            },
        });

        const field = screen.getByPlaceholderText("Search notes and artifacts");
        await fireEvent.input(field, { target: { value: "rain" } });
        const results = screen.getByRole("listbox", { name: "Results" });
        await vi.waitFor(() => expect(results).toHaveTextContent("In text"));
        const text = results.textContent!;
        expect(text.indexOf("Names")).toBeLessThan(text.indexOf("In text"));
        const options = screen.getAllByRole("option");
        expect(options.map((option) => option.textContent)).toEqual([
            expect.stringContaining("Rain"),
            expect.stringContaining("Water plan"),
        ]);
        expect(options[1].querySelector(".count")).toHaveTextContent("3");
        expect(options[0].querySelector(".count")).toBeNull();
        await fireEvent.click(options[1]);
        expect(onclose).toHaveBeenCalled();
        expect(opened).toHaveBeenCalledWith(
            { kind: "note", repoId: "sample", path: "Tools/Water plan.md" },
            { newTab: false },
        );
    });
});

describe("a text file in the search panel", () => {
    beforeEach(() => World.clear());

    // The search tells the kind by the name, and the file list by what the file holds.
    async function show(path: string, kind: "Text" | "Other", listed = true, second = false) {
        const world = new World();
        const name = path.slice(path.lastIndexOf("/") + 1);
        world.api.changeOnDisk("sample", path, "water:\n");
        if (second) {
            await world.api.addRepo({
                kind: "Open",
                root: "C:/samples/shed",
                sync: false,
                make: false,
            });
        }
        const tree = await world.api.listTree("sample");
        vi.spyOn(world.api, "listTree").mockResolvedValue(
            listed
                ? tree.map((one) => (one.path === path ? { ...one, kind: "Text" as const } : one))
                : tree.filter((one) => one.path !== path),
        );
        const hit = {
            repo_id: "sample",
            path,
            title: name,
            kind,
            group: "Name" as const,
            matches: 0,
            excerpt: "",
            at: null,
            ranges: [] as [number, number][],
            modified_ms: 0,
            insert: null,
        };
        // Each notebook is asked on its own, and the file is in one.
        vi.spyOn(world.api, "search").mockImplementation(async (request) => ({
            hits: request.repo_ids.includes("sample") ? [hit] : [],
            found: 1,
            matches: 0,
            notes: 0,
            notebooks: [],
            folders: [],
        }));
        const outside = vi.spyOn(world.api, "openExternal");
        await world.services.repos.start();
        await world.services.tree.load("sample");
        render(Harness, {
            props: {
                services: world.services,
                screen: SearchScreen,
                props: { repoId: "sample", onclose: vi.fn() },
            },
        });
        const field = screen.getByPlaceholderText("Search notes and artifacts");
        await fireEvent.input(field, { target: { value: name } });
        const option = await screen.findByRole("option");
        return { world, outside, option };
    }

    const target = (world: World) => TabState.target(world.services.tabs.activeTab());

    it("opens in Folium when the file list has it as text", async () => {
        const { world, outside, option } = await show("Tools/Makefile", "Other");

        await fireEvent.click(option);

        await vi.waitFor(() =>
            expect(target(world)).toMatchObject({ kind: "code", path: "Tools/Makefile" }),
        );
        expect(outside).not.toHaveBeenCalled();
    });

    it("has Open in its menu when the file list has it as text", async () => {
        const { world, option } = await show("Tools/Makefile", "Other");

        await fireEvent.contextMenu(option);

        await vi.waitFor(() => expect(get(world.services.overlays.store.menu)).toBeTruthy());
        const lines = get(world.services.overlays.store.menu)!.entries.filter(Menu.isItem);
        expect(lines.map((one) => one.label)).toContain("Open");
    });

    it("goes to another program when the file list does not have it", async () => {
        const { outside, option } = await show("Tools/Makefile", "Other", false);

        await fireEvent.click(option);

        await vi.waitFor(() => expect(outside).toHaveBeenCalledWith("sample", "Tools/Makefile"));
    });

    it.each([
        ["Tools/water.py", "angles"],
        ["Tools/seeds.txt", "list"],
    ] as const)("has the sign of the file list: %s", async (path, sign) => {
        const { option } = await show(path, "Text");

        expect(option.querySelector("path")).toHaveAttribute("d", GlyphPaths.all[sign]);
    });

    it.each([
        ["Tools/water.py", "Code"],
        ["Tools/seeds.txt", "Text"],
    ])("names the kind of %s with several notebooks", async (path, word) => {
        const { option } = await show(path, "Text", true, true);

        expect(within(option).getByRole("img", { name: word })).toBeInTheDocument();
    });
});
