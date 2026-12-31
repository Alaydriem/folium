import { render, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it } from "vitest";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import ScreenHarness from "./ScreenHarness.svelte";

const REPO = FakeApi.REPO_ID;
const PLAN = "Beds/Water plan.md";
const MOVED = "Plants/Water plan.md";

// Long enough for every answer of the fake to arrive and be drawn.
const settled = () => new Promise((resolve) => setTimeout(resolve, 40));

describe("an open note while Folium moves a file", () => {
    let world: World;
    // What the note showed at each step in the middle of a move.
    let seen: string[][];

    const content = () => document.querySelector(".cm-content")!;
    const missing = () =>
        [...content().querySelectorAll(".cm-link-missing")].map((found) => found.textContent!);
    const rooms = () => content().querySelectorAll(".cm-embed").length;
    const look = () => [...missing(), `rooms ${rooms()}`];

    const write = (path: string, text: string) =>
        world.api.changeOnDisk(REPO, path, text, "Action");

    const open = async (path: string, text: string) => {
        write(path, text);
        await world.services.tree.load(REPO);
        render(ScreenHarness, { services: world.services, repoId: REPO, path });
        await waitFor(() => expect(content()).not.toBeNull());
        await waitFor(() => expect(rooms()).toBe(1));
        await settled();
    };

    // A move as Rust does it: the file has its new name before the links have their new text.
    const moving = (texts: Record<string, string>, fails = false) => {
        world.api.renameEntry = async (repo, from, to) => {
            const preview = await world.api.renamePreview(repo, from, to);
            const { text } = await world.api.openDocument(repo, from);
            const files = world.api["repo"](repo).files;
            files.set(to, files.get(from)!);
            files.delete(from);
            write(to, text);
            await settled();
            seen.push(look());
            if (fails) {
                files.set(from, files.get(to)!);
                files.delete(to);
                write(from, text);
                throw new Error("made up");
            }
            for (const [path, next] of Object.entries(texts)) write(path, next);
            await settled();
            seen.push(look());
            return preview;
        };
    };

    const relocate = (from: string, to: string) => world.services.tree.relocate(REPO, from, to, []);

    beforeEach(async () => {
        await World.clear();
        world = new World();
        seen = [];
        document.body.replaceChildren();
        write(PLAN, "made up");
        write("Beds/gate.png", "made up");
    });

    const LINKING = "[plan](Beds/Water%20plan.md) x\n\n![Gate](Beds/gate.png)";
    const LINKED = "[plan](Plants/Water%20plan.md) x\n\n![Gate](Beds/gate.png)";

    it("keeps the links of a linking note drawn, and after Undo too", async () => {
        await open("Sample.md", LINKING);

        moving({ "Sample.md": LINKED });
        await relocate(PLAN, MOVED);
        await settled();
        moving({ "Sample.md": LINKING });
        await relocate(MOVED, PLAN);
        await settled();

        expect(seen).toEqual(Array(4).fill(["rooms 1"]));
        expect(look()).toEqual(["rooms 1"]);
    });

    it("keeps the relative links of the moved note drawn", async () => {
        const far = "Plants/Far/Water plan.md";
        write("Beds/North.md", "made up");
        // As Rust reads an address: from the folder of the note, with `..`.
        world.api.resolveLink = async (repo, raw, from = "") => {
            const address = /\]\((.*)\)$/.exec(raw)![1];
            const parts = from.split("/").slice(0, -1);
            let out = false;
            for (const part of address.split("/")) {
                if (part !== "..") parts.push(part);
                else if (parts.pop() === undefined) out = true;
            }
            const path = parts.join("/");
            const there = !out && world.api["repo"](repo).files.has(path);
            return { path: there ? path : null, heading: null, choices: [], places: [] };
        };
        await open(PLAN, "[n](North.md) x\n\n![Gate](gate.png)");

        const text = "[n](../../Beds/North.md) x\n\n![Gate](../../Beds/gate.png)";
        moving({ [far]: text });
        await relocate(PLAN, far);
        await settled();

        expect(content().textContent).toContain("n x");
        expect(seen).toEqual(Array(2).fill(["rooms 1"]));
        expect(look()).toEqual(["rooms 1"]);
    });

    it("has the right look after a move that failed", async () => {
        await open("Sample.md", LINKING);

        moving({}, true);
        await expect(relocate(PLAN, MOVED)).rejects.toThrow();
        await settled();

        expect(seen).toEqual([["rooms 1"]]);
        expect(look()).toEqual(["rooms 1"]);
    });

    it("shows a file that is really gone after the move as gone", async () => {
        await open("Sample.md", LINKING);

        // The linking note keeps the old address, so its link goes nowhere.
        moving({});
        await relocate(PLAN, MOVED);

        await waitFor(() => expect(missing()).toEqual(["[plan](Beds/Water%20plan.md)"]));
    });
});
