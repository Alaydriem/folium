import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import AppShell from "../../components/shell/AppShell.svelte";
import { PhoneShell } from "../../components/phone/PhoneShell";
import { TabState } from "../../components/shell/TabState";
import { FakeApi } from "../fake_api";
import BarHarness from "../phone/BarHarness.svelte";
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
        expect(side().getByRole("button", { name: "Settings" })).toBeEnabled();
    });

    it("keeps the file list while the graph shows", async () => {
        await show();
        await world.services.tabs.open({ kind: "graph", repoId: REPO });
        expect(await screen.findByRole("tree", { name: /^Files/ })).toBeInTheDocument();
    });
});

describe("moving the window by the top of the sidebar", () => {
    let world: World;
    let moves: () => number;

    const show = async (services = world.services) => {
        render(AppShell, { props: { services } });
        await waitFor(() => expect(get(services.repos.ready)).toBe(true));
        await screen.findByRole("treeitem", { name: "Plan" });
    };
    const side = () => within(screen.getByRole("navigation", { name: "Sidebar" }));
    const search = () => side().getByRole("button", { name: "Search" });
    const region = (element: Element) => element.closest("[data-tauri-drag-region]");

    const mouse = { pointerType: "mouse", isPrimary: true, button: 0, buttons: 1 };
    // A press, a travel of `far` pixels, the end of it and the click that a browser then gives.
    const press = async (element: Element, far: number, kind: object = {}) => {
        const pointer = { ...mouse, ...kind };
        await fireEvent.pointerDown(element, { ...pointer, clientX: 30, clientY: 20 });
        await fireEvent.pointerMove(element, { ...pointer, clientX: 30 + far, clientY: 20 });
        await fireEvent.pointerUp(element, { ...pointer, buttons: 0 });
        await fireEvent.click(element, { detail: 1 });
    };
    const searched = () => get(world.services.searches);

    const prepare = async (mobile: boolean) => {
        await World.clear();
        world = new World(mobile);
        world.api.changeOnDisk(REPO, "Plan.md", "words");
        moves = () => world.window.calls.filter((call) => call === "drag").length;
    };

    beforeEach(() => prepare(false));

    it("has one drag region over the row, its padding and the space in it", async () => {
        await show();
        const head = region(search())!;
        expect(head).toHaveAttribute("data-tauri-drag-region", "deep");
        // The element that holds the padding of the panel is the region, not the row in it.
        expect(head.parentElement).toBe(screen.getByRole("navigation", { name: "Sidebar" }));
        expect(region(search().parentElement!)).toBe(head);
        // A button that says it is a region itself would move the window at once.
        expect(search()).not.toHaveAttribute("data-tauri-drag-region");
        expect(region(screen.getByRole("treeitem", { name: "Plan" }))).toBeNull();
        expect(region(side().getByRole("button", { name: "Files" }))).toBeNull();
    });

    it("moves the window for a press on the search field that travels", async () => {
        await show();
        await press(search(), 5);
        expect(moves()).toBe(1);
        expect(searched()).toBe(0);
    });

    it("searches for a press that stays, also for one that shakes", async () => {
        await show();
        await press(search(), 4);
        expect(moves()).toBe(0);
        expect(searched()).toBe(1);
    });

    it("takes the next click when the system kept the release and the click", async () => {
        await show();
        const button = search();
        await fireEvent.pointerDown(button, { ...mouse, clientX: 30, clientY: 20 });
        await fireEvent.pointerMove(window, { ...mouse, clientX: 60, clientY: 20 });
        expect(button).toHaveAttribute("data-dragged");
        await fireEvent.pointerMove(window, { ...mouse, clientX: 90, clientY: 20 });
        expect(moves()).toBe(1);

        await press(button, 0);
        expect(button).not.toHaveAttribute("data-dragged");
        expect(searched()).toBe(1);
    });

    it("moves nothing once the button of the mouse is up", async () => {
        await show();
        const button = search();
        await fireEvent.pointerDown(button, { ...mouse, clientX: 30, clientY: 20 });
        await fireEvent.pointerUp(window, { ...mouse, buttons: 0 });
        await fireEvent.pointerMove(window, { ...mouse, clientX: 90, clientY: 20 });
        expect(moves()).toBe(0);
    });

    it("never moves for a touch, a pen or another mouse button", async () => {
        await show();
        await press(search(), 20, { pointerType: "touch" });
        await press(search(), 20, { pointerType: "pen" });
        await press(search(), 20, { button: 2, buttons: 2 });
        expect(moves()).toBe(0);
        expect(get(world.services.searches)).toBe(3);
    });

    it("leaves a click of a key alone after a drag", async () => {
        await show();
        await fireEvent.pointerDown(search(), { ...mouse, clientX: 30, clientY: 20 });
        await fireEvent.pointerMove(window, { ...mouse, clientX: 60, clientY: 20 });
        await fireEvent.click(search(), { detail: 0 });
        expect(searched()).toBe(1);
    });

    it("has no drag region and moves nothing on a tablet", async () => {
        await prepare(true);
        await show();
        expect(region(search())).toBeNull();
        await press(search(), 30);
        expect(moves()).toBe(0);
        expect(searched()).toBe(1);
    });

    it.each([false, true])(
        "gives the top bar of a narrow window the same, mobile %s",
        async (on) => {
            await prepare(on);
            const phone = new PhoneShell(world.services);
            phone.narrow = true;
            await world.services.repos.start();
            const path = "Plan.md";
            render(BarHarness, { props: { services: world.services, phone, repoId: REPO, path } });
            const back = screen.getAllByRole("button", { name: "Back" })[0];
            expect(region(back) !== null).toBe(!on);
            await press(back, 30);
            expect(moves()).toBe(on ? 0 : 1);
        },
    );
});
