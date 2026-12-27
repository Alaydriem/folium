import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import { CoverRequests } from "../../js/app/editor/CoverRequests";
import { FakeApi } from "../fake_api";
import { World } from "./world";

const REPO = FakeApi.REPO_ID;

describe("window", () => {
    let world: World;

    const show = async () => {
        const view = render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        return view;
    };
    // The panel of a note has tabs of its own.
    const tabs = () =>
        screen.queryAllByRole("tab").filter((tab) => !tab.closest('[role="tablist"]'));

    beforeEach(async () => {
        await World.clear();
        world = new World();
        world.api.changeOnDisk(REPO, "Plan.md", "first words");
    });

    it("shows the repos screen with one action when there is no repo", async () => {
        await world.api.removeRepo(REPO);
        await show();
        // The step for the name of git comes first.
        await fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
        expect(
            await screen.findByRole("heading", { name: "Where are your notes?" }),
        ).toBeInTheDocument();
        expect(screen.getAllByRole("button", { name: "Choose folder" })).toHaveLength(1);
    });

    it("lists the tabs in a tablist and closes the focused one with Delete", async () => {
        await show();
        await world.services.tabs.open(world.note("Plan.md"));
        const tab = await screen.findByRole("tab", { name: "Plan" });
        const list = screen.getByRole("tablist", { name: "Tabs" });
        expect(list.getAttribute("aria-owns")).toContain(tab.id);
        expect(within(list).queryByRole("button")).toBeNull();
        await fireEvent.keyDown(tab, { key: "Delete" });
        await waitFor(() => expect(tabs()).toHaveLength(0));
        await fireEvent.keyDown(window, { key: "T", ctrlKey: true, shiftKey: true });
        await waitFor(() => expect(tabs()).toHaveLength(1));
    });

    it("opens a closed note with its cover picker when a menu asks for a cover", async () => {
        await show();
        CoverRequests.shared.ask(REPO, "Plan.md");
        await world.services.tabs.open(world.note("Plan.md"));
        expect(await screen.findByText("first words")).toBeInTheDocument();
        expect(await screen.findByRole("dialog", { name: "Choose a cover" })).toBeInTheDocument();
    });

    it("keeps the width that the edge of the sidebar was moved to", async () => {
        const view = await show();
        const edge = await screen.findByRole("separator", { name: "Width of the sidebar" });
        const width = () => Number(screen.getByRole("separator").getAttribute("aria-valuenow"));
        const usual = width();
        await fireEvent.keyDown(edge, { key: "ArrowRight" });
        await fireEvent.keyDown(edge, { key: "ArrowRight" });
        const wide = width();
        expect(wide).toBeGreaterThan(usual);

        view.unmount();
        await show();
        await waitFor(() => expect(width()).toBe(wide));
        await fireEvent.dblClick(screen.getByRole("separator"));
        expect(width()).toBe(usual);
    });

    it("shows the new text when the file changes on disk", async () => {
        await show();
        await world.services.tabs.open(world.note("Plan.md"));
        expect(await screen.findByText("first words")).toBeInTheDocument();
        world.api.changeOnDisk(REPO, "Plan.md", "second words");
        expect(await screen.findByText("second words")).toBeInTheDocument();
    });

    it("says that the file of a tab is gone and offers search", async () => {
        await show();
        await world.services.tabs.open(world.note("Plan.md"));
        await screen.findByText("first words");
        await world.api.deleteEntry(REPO, "Plan.md");
        expect(await screen.findByRole("heading", { name: "Plan is gone" })).toBeInTheDocument();
        const gone = screen.getByRole("heading", { name: "Plan is gone" }).parentElement!;
        await fireEvent.click(within(gone).getByRole("button", { name: "Search" }));
        expect(await screen.findByRole("dialog", { name: "Search" })).toBeInTheDocument();
    });

    it("says that the folder of a repo cannot be read", async () => {
        vi.spyOn(world.api, "listTree").mockRejectedValue("denied");
        await show();
        expect(await screen.findByText("Folium cannot read this folder.")).toBeInTheDocument();
    });

    it("refuses a dropped file, and still changes the order of the tabs", async () => {
        const view = await show();
        await world.services.tabs.open(world.note("Plan.md"));
        await world.services.tabs.open({ kind: "graph", repoId: REPO }, { newTab: true });
        await waitFor(() => expect(tabs()).toHaveLength(2));
        const slot = (at: number) => tabs()[at].closest<HTMLElement>('[draggable="true"]')!;
        const names = () => tabs().map((tab) => tab.textContent?.trim());
        const [first, second] = names();

        const file = { types: ["Files"], getData: () => "" };
        expect(await fireEvent.dragOver(slot(0), { dataTransfer: file })).toBe(false);
        expect(await fireEvent.drop(slot(0), { dataTransfer: file })).toBe(false);
        expect(names()).toEqual([first, second]);

        const data = new Map<string, string>();
        const dataTransfer = {
            types: ["application/x-folium-tab"],
            setData: (type: string, value: string) => data.set(type, value),
            getData: (type: string) => data.get(type) ?? "",
        };
        await fireEvent.dragStart(slot(1), { dataTransfer });
        await fireEvent.dragOver(slot(0), { dataTransfer });
        await fireEvent.drop(slot(0), { dataTransfer });
        await waitFor(() => expect(names()).toEqual([second, first]));
        view.unmount();
    });

    it("saves every screen before the window closes", async () => {
        await show();
        const order: string[] = [];
        world.services.flushes.register(
            () => ({ tabId: "x", repoId: REPO, path: "Plan.md" }),
            async () => {
                order.push("flush");
            },
        );
        await world.window.close();
        expect(order).toEqual(["flush"]);
        expect(world.window.calls).toEqual(["close", "destroy"]);
    });

    it("asks before it closes a window that could not save", async () => {
        await show();
        world.services.flushes.register(
            () => ({ tabId: "x", repoId: REPO, path: "Plan.md" }),
            () => Promise.reject(new Error("disk full")),
        );
        const closing = world.window.close();
        await fireEvent.click(await screen.findByRole("button", { name: "Keep it open" }));
        await closing;
        expect(world.window.calls).toEqual(["close"]);
    });

    it("goes from the sidebar to the graph tab of the repo that is open", async () => {
        await show();
        await world.services.tabs.open({ kind: "graph", repoId: REPO, path: "Plan.md" });
        await world.services.tabs.open(world.note("Plan.md"), { newTab: true });
        const graph = await screen.findByRole("button", { name: "Graph" });
        await fireEvent.click(graph);
        await world.services.tabs.saved();
        expect(get(world.services.tabs.state).tabs).toHaveLength(2);
        expect(TabState.target(world.services.tabs.activeTab())?.kind).toBe("graph");
        await fireEvent.click(graph, { ctrlKey: true });
        await world.services.tabs.saved();
        expect(get(world.services.tabs.state).tabs).toHaveLength(3);
    });

    it("keeps the focus on the repo name for the keyboard, and not after a click", async () => {
        await show();
        const name = await screen.findByRole("button", { name: "Sample notes" });
        for (const [detail, kept] of [
            [1, false],
            [0, true],
        ] as const) {
            name.focus();
            await fireEvent.click(name, { detail });
            const menu = await screen.findByRole("menu");
            await fireEvent.keyDown(menu, { key: "Escape" });
            await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
            expect(document.activeElement === name).toBe(kept);
        }
    });
});
