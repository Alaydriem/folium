import { beforeEach, describe, expect, it } from "vitest";
import { get } from "svelte/store";
import { Menu, type MenuEntry, type MenuItem } from "../../js/app/overlay/Menu";
import { MenuBuilder } from "../../js/app/MenuBuilder";
import { TabState } from "../../components/shell/TabState";
import { World } from "../shell/world";

describe("pinned tabs", () => {
    let world: World;

    const tabs = () => world.services.tabs;
    const paths = () => get(tabs().state).tabs.map((tab) => TabState.target(tab)?.path);
    const id = (path: string) =>
        get(tabs().state).tabs.find((tab) => TabState.target(tab)?.path === path)!.id;
    const menu = (path: string): MenuItem[] =>
        new MenuBuilder(world.services)
            .for({ kind: "tab", tabId: id(path) })
            .filter((one: MenuEntry): one is MenuItem => Menu.isItem(one));

    beforeEach(async () => {
        await World.clear();
        world = new World();
        for (const path of ["a.md", "b.md", "c.md"]) {
            await tabs().open(world.note(path), { newTab: true });
        }
    });

    it("stands before the others, also after a move", async () => {
        await tabs().pin(id("c.md"), true);
        expect(paths()).toEqual(["c.md", "a.md", "b.md"]);
        await tabs().move(id("a.md"), id("c.md"));
        expect(paths()).toEqual(["c.md", "a.md", "b.md"]);
    });

    it("stays open when it or the others are closed", async () => {
        await tabs().pin(id("a.md"), true);
        expect(await tabs().close(id("a.md"))).toBe(false);
        await menu("c.md").find((item) => item.label === "Close the others")!.pick!({
            label: "",
            icon: "tab",
        });
        await expect.poll(paths).toEqual(["a.md", "c.md"]);
    });

    it("can be closed again after Unpin", async () => {
        await tabs().pin(id("a.md"), true);
        expect(menu("a.md").map((item) => item.label)).toContain("Unpin");
        await tabs().pin(id("a.md"), false);
        expect(menu("a.md").map((item) => item.label)).toContain("Pin");
        expect(await tabs().close(id("a.md"))).toBe(true);
    });

    it("is still pinned after a restart and after its note is renamed", async () => {
        await tabs().pin(id("b.md"), true);
        tabs().rename(world.note("b.md").repoId, "b.md", "d.md");
        await tabs().saved();
        world = new World();
        await tabs().restore();
        expect(paths()).toEqual(["d.md", "a.md", "c.md"]);
        expect(await tabs().close(id("d.md"))).toBe(false);
    });
});
