import { writable } from "svelte/store";
import { describe, expect, it, vi } from "vitest";
import { LookManager } from "../../js/app/LookManager";
import { RepoLook } from "../../js/app/RepoLook";
import { FolderPalette } from "../../js/app/graph/FolderPalette";
import { GraphManager } from "../../js/app/graph/GraphManager";
import type { GraphNode } from "../../js/bindings";
import { GraphWorld } from "./graph_world";

async function nested() {
    const world = new GraphWorld();
    world.data = { nodes: [], edges: [] };
    world.add("Home/Garden/Beds", "Home/Garden/Deep/Peas", "Home/Kitchen/Soup", "Home/Start");
    world.link("Home/Garden/Beds", "Home/Kitchen/Soup");
    world.link("Home/Garden/Deep/Peas", "Home/Start");
    const looks = new LookManager(world.api, world.api.events, writable({}));
    await looks.start();
    const manager = new GraphManager(world.api, "sample", looks);
    const stop = manager.watch(world.api.events);
    await vi.waitFor(() => expect(manager.current().nodes).toHaveLength(4));
    const color = (name: string) =>
        manager.current().nodes.find((node) => node.path === `${name}.md`)?.color;
    return { looks, manager, color, stop };
}

function node(folder: string, title: string) {
    return { path: `${folder}/${title}.md`, title, folder, links: 0 } as GraphNode;
}

describe("graph colors", () => {
    it("colors the top folders below the folder that all notes are in", async () => {
        const { color } = await nested();

        expect(color("Home/Garden/Beds")).toBe("--color-leaf");
        expect(color("Home/Garden/Deep/Peas")).toBe("--color-leaf");
        expect(color("Home/Kitchen/Soup")).toBe("--color-sun");
        expect(color("Home/Start")).toBe("--color-quiet");
    });

    it("takes the color of the nearest colored folder, also when it changes", async () => {
        const { looks, manager, color } = await nested();

        await looks.setColor("sample", "Home", "Plum");
        await looks.setColor("sample", "Home/Garden/Deep", "Clay");

        await vi.waitFor(() => expect(color("Home/Garden/Deep/Peas")).toBe("--color-clay"));
        expect(color("Home/Garden/Beds")).toBe("--color-plum");
        expect(color("Home/Start")).toBe("--color-plum");
        expect(manager.summary().folders).toEqual([
            { folder: "Home", color: "--color-plum", count: 3 },
            { folder: "Home/Garden/Deep", color: "--color-clay", count: 1 },
        ]);
    });

    it("keeps the color of a folder when a new, smaller folder comes before it by name", () => {
        const notes = [node("Plants", "Mint"), node("Plants", "Basil"), node("Tools", "Rake")];
        const more = [
            ...notes,
            node("Plants", "Bean"),
            node("Tools", "Hoe"),
            node("Inbox", "Idea"),
        ];

        const before = new FolderPalette(notes, notes);
        const after = new FolderPalette(more, more);

        for (const folder of ["Plants", "Tools"]) {
            expect(after.color(folder)).toBe(before.color(folder));
        }
        expect(after.color("Inbox")).not.toBe(after.color("Tools"));
    });

    it("gives a folder with no chosen color one that no other folder has, while there is one", () => {
        const notes = [node("Beds", "North"), node("Notes", "Soup"), node("Seasons", "Autumn")];
        const look = new RepoLook({
            folders: {
                Beds: { icon: null, color: "Leaf", hidden: false },
                Seasons: { icon: null, color: "Sun", hidden: false },
            },
            pins: [],
            covers: {},
            sets: {},
        });

        expect(new FolderPalette(notes, notes, look).color("Notes")).toBe("--color-water");
    });
});
