import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { SplitRoom } from "../../components/shell/SplitRoom";
import { TabManager } from "../../js/app/TabManager";
import { FakeApi } from "../fake_api";
import { mockInvoke } from "../tauri";
import { World } from "./world";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "windows" }));

const REPO = FakeApi.REPO_ID;

describe("the room for two sides", () => {
    it("needs two sides of 360 px and the line between them", () => {
        expect(SplitRoom.fits(720 + SplitRoom.GAP)).toBe(true);
        expect(SplitRoom.fits(719 + SplitRoom.GAP)).toBe(false);
        // Not measured yet.
        expect(SplitRoom.fits(0)).toBe(true);
    });

    it("keeps each side at 360 px or more", () => {
        const room = 1000 + SplitRoom.GAP;
        expect(SplitRoom.share(0.2, room)).toBeCloseTo(0.36);
        expect(SplitRoom.share(0.9, room)).toBeCloseTo(0.64);
        expect(SplitRoom.share(0.55, room)).toBeCloseTo(0.55);
    });
});

describe("two tabs side by side", () => {
    let world: World;
    // The width of the window and of the page area, which happy-dom does not have.
    let windowWidth = 1400;
    let room = 1008;

    const state = () => get(world.services.tabs.state);
    const activeId = () => state().activeId;
    const share = () => state().split!.share;
    const onScreen = () => [...document.querySelectorAll<HTMLElement>(".screen:not([hidden])")];
    const side = (name: "left" | "right") =>
        document.querySelector<HTMLElement>(`[data-side="${name}"]`);
    const line = () => screen.queryByRole("separator", { name: "Width of the two sides" });

    const show = async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    };

    // Beds on the left, Seeds on the right and in use.
    const two = async () => {
        await show();
        await world.services.tabs.open(world.note("Beds.md"));
        await world.services.tabs.beside(world.note("Seeds.md"), "right");
        await screen.findByText("Peas by the wall.");
        await screen.findByText("Beans in May.");
        const { left, right } = state().split!;
        return { left, right };
    };

    beforeEach(async () => {
        await World.clear();
        world = new World();
        world.api.changeOnDisk(REPO, "Beds.md", "Peas by the wall.");
        world.api.changeOnDisk(REPO, "Seeds.md", "Beans in May.");
        world.api.changeOnDisk(REPO, "art/page.html", "<p>Clock</p>");
        mockInvoke({
            artifact_access: () => ({ url: "about:blank", external: false, restart: false }),
            artifact_storage_all: () => ({}),
        });
        windowWidth = 1400;
        room = 1008;
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
            this: HTMLElement,
        ) {
            return this.classList.contains("content") ? room : windowWidth;
        });
    });
    afterEach(() => vi.restoreAllMocks());

    it("shows one screen without a split", async () => {
        await show();
        await world.services.tabs.open(world.note("Beds.md"));
        await world.services.tabs.open(world.note("Seeds.md"), { newTab: true });
        await screen.findByText("Beans in May.");

        expect(onScreen()).toHaveLength(1);
        expect(line()).toBeNull();
        expect(side("left")).toBeNull();
    });

    it("shows both screens, each on its side", async () => {
        await two();

        expect(onScreen()).toHaveLength(2);
        expect(side("left")).toHaveTextContent("Peas by the wall.");
        expect(side("right")).toHaveTextContent("Beans in May.");
        expect(side("right")).toHaveClass("used");
        expect(side("left")).not.toHaveClass("used");
        expect(line()).toBeInTheDocument();
    });

    it("keeps the screens mounted when the split starts, swaps its sides and ends", async () => {
        await show();
        await world.services.tabs.open(world.note("Beds.md"));
        await screen.findByText("Peas by the wall.");
        const first = onScreen()[0];
        // A box that moves in the page is removed and added, and its frames load again.
        const removed: Node[] = [];
        const watch = new MutationObserver((records) =>
            records.forEach((record) => removed.push(...record.removedNodes)),
        );
        watch.observe(first.closest(".content")!, { childList: true });

        await world.services.tabs.beside(world.note("Seeds.md"), "right");
        await screen.findByText("Beans in May.");
        expect(side("left")).toContainElement(first);

        await world.services.tabs.besideTab(state().split!.left, "right");
        await waitFor(() => expect(side("right")).toContainElement(first));

        await world.services.tabs.endSplit();
        await waitFor(() => expect(line()).toBeNull());
        watch.takeRecords().forEach((record) => removed.push(...record.removedNodes));
        watch.disconnect();

        const boxes = removed.filter((node) => (node as Element).hasAttribute?.("data-place"));
        expect(boxes).toHaveLength(0);
        expect(first.isConnected).toBe(true);
        expect(onScreen()).toHaveLength(1);
    });

    it("shows only the side in use when there is no room, and keeps the split", async () => {
        room = 700;
        await show();
        await world.services.tabs.open(world.note("Beds.md"));
        await world.services.tabs.beside(world.note("Seeds.md"), "right");
        await screen.findByText("Beans in May.");

        expect(onScreen()).toHaveLength(1);
        expect(onScreen()[0]).toHaveTextContent("Beans in May.");
        expect(line()).toBeNull();
        expect(state().split).not.toBeNull();
    });

    it("shows only the side in use in a window of the size of a phone", async () => {
        windowWidth = 400;
        room = 1008;
        await show();
        await world.services.tabs.open(world.note("Beds.md"));
        await world.services.tabs.beside(world.note("Seeds.md"), "right");

        await waitFor(() => expect(onScreen()).toHaveLength(1));
        expect(line()).toBeNull();
        expect(state().split).not.toBeNull();
    });

    it("uses the side that is pressed, and leaves the press to the page", async () => {
        const { left } = await two();
        const pressed = vi.fn();
        const words = screen.getByText("Peas by the wall.");
        words.addEventListener("pointerdown", pressed);

        expect(await fireEvent.pointerDown(words, { button: 0 })).toBe(true);

        expect(pressed).toHaveBeenCalled();
        await waitFor(() => expect(activeId()).toBe(left));
        await waitFor(() => expect(side("left")).toHaveClass("used"));
    });

    it("does nothing for a press on the side in use", async () => {
        await two();
        const select = vi.spyOn(TabManager.prototype, "select");

        await fireEvent.pointerDown(screen.getByText("Beans in May."), { button: 0 });

        expect(select).not.toHaveBeenCalled();
    });

    it("uses the side that something is dropped on", async () => {
        const { left } = await two();
        const dataTransfer = { types: [], files: [], getData: () => "" };

        await fireEvent.drop(side("left")!.querySelector(".cm-content")!, { dataTransfer });

        await waitFor(() => expect(activeId()).toBe(left));
    });

    it("uses the side that the Tab key moves the focus into", async () => {
        const { left, right } = await two();
        const inside = side("left")!.querySelector<HTMLElement>(".cm-content")!;

        // Focus that a program moves, or that comes back with the window, chooses nothing.
        await fireEvent.focusIn(inside);
        expect(activeId()).toBe(right);

        await fireEvent.keyDown(document.body, { key: "Tab" });
        await fireEvent.focusIn(inside);
        await waitFor(() => expect(activeId()).toBe(left));
    });

    it("uses the side of an artifact whose frame takes the focus", async () => {
        await show();
        await world.services.tabs.open({ kind: "artifact", repoId: REPO, path: "art/page.html" });
        await world.services.tabs.beside(world.note("Seeds.md"), "right");
        const frame = await screen.findByTitle("page.html");
        const { left, right } = state().split!;

        await fireEvent.blur(window);
        expect(activeId()).toBe(right);

        vi.spyOn(document, "activeElement", "get").mockReturnValue(frame);
        await fireEvent.blur(window);
        await waitFor(() => expect(activeId()).toBe(left));
    });

    const editor = (name: "left" | "right") =>
        side(name)!.querySelector<HTMLElement>(".cm-content")!;

    it("leaves the focus where a press in the other side puts it", async () => {
        const { left } = await two();
        editor("right").focus();

        // As the browser does it: the press is heard, and then the focus moves.
        await fireEvent.pointerDown(editor("left"), { button: 0 });
        editor("left").focus();
        await waitFor(() => expect(activeId()).toBe(left));

        expect(document.activeElement).toBe(editor("left"));
    });

    it("takes the focus out of the side that a key leaves", async () => {
        await two();
        editor("right").focus();

        await world.services.tabs.cycle(1);

        await waitFor(() =>
            expect(side("right")).not.toContainElement(document.activeElement as HTMLElement),
        );
    });

    describe("with a frame that has the focus", () => {
        let focused: Element = document.body;

        // Two artifacts, Clock on the left and Plan on the right and in use.
        const pages = async () => {
            world.api.changeOnDisk(REPO, "art/plan.html", "<p>Plan</p>");
            await show();
            const page = (path: string) => ({ kind: "artifact" as const, repoId: REPO, path });
            await world.services.tabs.open(page("art/page.html"));
            await world.services.tabs.beside(page("art/plan.html"), "right");
            const clock = await screen.findByTitle("page.html");
            const plan = await screen.findByTitle("plan.html");
            const { left, right } = state().split!;
            focused = document.body;
            vi.spyOn(document, "activeElement", "get").mockImplementation(() => focused);
            vi.useFakeTimers();
            return { clock, plan, left, right };
        };

        // The window hears of the first frame only.
        const take = async (frame: Element) => {
            focused = frame;
            await fireEvent.blur(window);
            await vi.advanceTimersByTimeAsync(0);
        };

        afterEach(() => vi.useRealTimers());

        it("uses the side of the other frame when the focus goes there", async () => {
            const { clock, plan, left, right } = await pages();
            await take(clock);
            expect(activeId()).toBe(left);

            focused = plan;
            await vi.advanceTimersByTimeAsync(200);

            expect(activeId()).toBe(right);
        });

        it("stops looking when the focus is in no frame", async () => {
            const { clock, plan, left } = await pages();
            await take(clock);
            const stopped = vi.spyOn(window, "clearInterval");

            focused = document.body;
            await vi.advanceTimersByTimeAsync(200);
            expect(stopped).toHaveBeenCalled();
            focused = plan;
            await vi.advanceTimersByTimeAsync(1000);

            expect(activeId()).toBe(left);
        });

        it("stops looking when the split ends", async () => {
            const { clock } = await pages();
            const started = vi.spyOn(window, "setInterval");
            const stopped = vi.spyOn(window, "clearInterval");
            const looks = () =>
                started.mock.results
                    .filter((_, at) => started.mock.calls[at][1] === 200)
                    .map((result) => result.value);
            await take(clock);
            expect(looks()).toHaveLength(1);

            await world.services.tabs.endSplit();
            await vi.advanceTimersByTimeAsync(0);

            expect(stopped).toHaveBeenCalledWith(looks()[0]);
        });

        it("stops looking when the window goes away", async () => {
            const { clock } = await pages();
            const started = vi.spyOn(window, "setInterval");
            const stopped = vi.spyOn(window, "clearInterval");
            await take(clock);
            const at = started.mock.calls.findIndex((call) => call[1] === 200);

            cleanup();

            expect(stopped).toHaveBeenCalledWith(started.mock.results[at].value);
        });
    });

    it("moves the line with the arrow keys and makes the sides equal by a double press", async () => {
        room = 1608;
        await two();

        await fireEvent.keyDown(line()!, { key: "ArrowRight" });
        await fireEvent.keyDown(line()!, { key: "ArrowRight" });
        expect(share()).toBeCloseTo(0.54);
        expect(line()).toHaveAttribute("aria-valuenow", "54");

        await fireEvent.keyDown(line()!, { key: "ArrowLeft" });
        expect(share()).toBeCloseTo(0.52);

        await fireEvent.dblClick(line()!);
        expect(share()).toBe(0.5);
    });

    it("moves the line with the pointer and keeps it when it is let go", async () => {
        const kept = vi.spyOn(TabManager.prototype, "share");
        await two();
        const at = (clientX: number) => ({ button: 0, clientX, pointerId: 1 });

        await fireEvent.pointerDown(line()!, at(500));
        await fireEvent.pointerMove(line()!, at(600));
        expect(share()).toBeCloseTo(0.6);
        expect(kept).toHaveBeenLastCalledWith(expect.any(Number), false);
        expect(line()!.parentElement).toHaveClass("moving");

        // Neither side gets narrower than 360 px.
        await fireEvent.pointerUp(line()!, at(900));
        expect(share()).toBeCloseTo(0.64);
        expect(kept).toHaveBeenLastCalledWith(expect.any(Number), true);
        expect(line()!.parentElement).not.toHaveClass("moving");
    });

    it("says in its own side that an empty tab has nothing open", async () => {
        await show();
        await world.services.tabs.open(world.note("Beds.md"));
        const note = activeId()!;
        await world.services.tabs.blank();
        await world.services.tabs.besideTab(note, "left");
        await screen.findByText("Peas by the wall.");

        const empty = screen.getAllByRole("heading", { name: "Nothing is open" });
        expect(empty).toHaveLength(1);
        expect(side("right")).toContainElement(empty[0]);
        expect(side("left")).toHaveTextContent("Peas by the wall.");
    });
});
