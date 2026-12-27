import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { beforeEach, describe, expect, it } from "vitest";
import { get } from "svelte/store";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import { FakeApi } from "../fake_api";
import { World } from "./world";

const REPO = FakeApi.REPO_ID;

describe("side panel", () => {
    let world: World;

    const show = async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    };
    const side = () => within(screen.getByRole("navigation", { name: "Sidebar" }));
    const shownPath = () => TabState.target(world.services.tabs.activeTab())?.path;

    beforeEach(async () => {
        await World.clear();
        world = new World();
        world.api.changeOnDisk(REPO, "Beds/North.md", "soil");
        world.api.changeOnDisk(REPO, "Plan.md", "words");
        world.api.changeOnDisk(REPO, "Inbox/Seed.md", "seed");
    });

    it("lists the pinned notes above the files and opens one", async () => {
        await world.api.setPin(REPO, "Beds/North.md", true);
        await show();
        const pinned = await screen.findByRole("group", { name: "Pinned" });
        await fireEvent.click(within(pinned).getByRole("button", { name: "North" }));
        await waitFor(() => expect(shownPath()).toBe("Beds/North.md"));
    });

    it("shows no pinned part when nothing is pinned", async () => {
        await show();
        await screen.findByRole("treeitem", { name: "Plan" });
        expect(screen.queryByRole("group", { name: "Pinned" })).toBeNull();
    });

    it("drops a pin of a file that is gone", async () => {
        await world.api.setPin(REPO, "Gone.md", true);
        await show();
        await screen.findByRole("treeitem", { name: "Plan" });
        expect(screen.queryByRole("group", { name: "Pinned" })).toBeNull();
    });

    it("opens the inbox folder in the file list", async () => {
        await show();
        await screen.findByRole("treeitem", { name: "Inbox" });
        expect(screen.queryByRole("treeitem", { name: "Seed" })).toBeNull();
        await fireEvent.click(side().getByRole("button", { name: "Inbox" }));
        expect(await screen.findByRole("treeitem", { name: "Seed" })).toBeInTheDocument();
    });

    it("shows the Inbox button only when the repo has its Inbox folder", async () => {
        world = new World();
        world.api.changeOnDisk(REPO, "Plan.md", "words");
        await show();
        await screen.findByRole("treeitem", { name: "Plan" });
        expect(side().queryByRole("button", { name: "Inbox" })).toBeNull();
        world.api.changeOnDisk(REPO, "Inbox/Later.md", "later");
        expect(await side().findByRole("button", { name: "Inbox" })).toBeInTheDocument();
    });

    it("goes back to the last note tab with Files", async () => {
        await show();
        await world.services.tabs.open(world.note("Plan.md"));
        await world.services.tabs.open({ kind: "graph", repoId: REPO }, { newTab: true });
        await fireEvent.click(side().getByRole("button", { name: "Files" }));
        await waitFor(() => expect(shownPath()).toBe("Plan.md"));
    });

    it("chooses no view and shows no sync state without a repo", async () => {
        await world.api.removeRepo(REPO);
        await show();
        expect(side().queryByRole("button", { pressed: true })).toBeNull();
        expect(side().queryByRole("status")).toBeNull();
        expect(side().getByRole("button", { name: "Repos and settings" })).toBeEnabled();
    });

    it("keeps the file list while the graph shows", async () => {
        await show();
        await world.services.tabs.open({ kind: "graph", repoId: REPO });
        expect(await screen.findByRole("tree", { name: "Files" })).toBeInTheDocument();
    });
});
