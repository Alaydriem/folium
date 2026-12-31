import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabDrag } from "../../components/shell/TabDrag";
import { TabState } from "../../components/shell/TabState";
import { TabManager } from "../../js/app/TabManager";
import { FakeApi } from "../fake_api";
import { Pointer } from "../overlay/pointer";
import { mockInvoke } from "../tauri";
import { World } from "./world";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "ios" }));

const REPO = FakeApi.REPO_ID;

describe("a split with a finger", () => {
    let world: World;
    // What lies under the finger.
    let under: Element | null = null;

    const state = () => get(world.services.tabs.state);
    const pathOf = (id: string) => TabState.target(state().tabs.find((tab) => tab.id === id))?.path;
    const sides = () => {
        const { split } = state();
        return split && [pathOf(split.left), pathOf(split.right)];
    };
    const order = () => state().tabs.map((tab) => TabState.target(tab)?.path);
    const idOf = (path: string) =>
        state().tabs.find((tab) => TabState.target(tab)?.path === path)!.id;
    // Not the tabs of the side panel of a note.
    const tabs = () =>
        screen.queryAllByRole("tab").filter((tab) => !tab.closest('[role="tablist"]'));
    const tab = (name: string) => tabs().find((one) => one.textContent!.includes(name))!;
    const slot = (name: string) => tab(name).closest<HTMLElement>(".slot")!;
    const area = () => screen.queryByTestId("split-drop");
    const dotted = () => screen.queryByTestId("split-drop-side");
    const menu = () => screen.queryByRole("menu");

    const send = async (on: Element, type: string, x: number, y: number, init = {}) => {
        on.dispatchEvent(Pointer.event(type, x, y, init));
        await tick();
    };

    // A finger rests on a tab until it is lifted.
    const hold = async (name: string) => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        await send(tab(name), "pointerdown", 40, 20);
        await vi.advanceTimersByTimeAsync(500);
    };

    // The page area is 1000 wide, from 100 to 1100, under the row of tabs.
    const measure = () => {
        const place = area()!;
        place.getBoundingClientRect = () => ({ left: 100, width: 1000 }) as DOMRect;
        return place;
    };

    // The finger goes to a quarter or the middle of the page.
    const over = async (name: string, x: number) => {
        // The first move shows the area.
        await send(tab(name), "pointermove", 40, 200);
        under = measure();
        await send(tab(name), "pointermove", x, 200);
    };

    const leave = async (name: string, x: number, y = 200) => {
        await send(tab(name), "pointerup", x, y);
        vi.useRealTimers();
    };

    const open = async (...paths: string[]) => {
        for (const path of paths) {
            await world.services.tabs.open(world.note(path), { newTab: true });
        }
    };

    const start = async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    };

    // Beds, Seeds and Pots, with Pots in use.
    const show = async () => {
        await start();
        await open("Beds.md", "Seeds.md", "Pots.md");
        await waitFor(() => expect(tabs()).toHaveLength(3));
    };

    beforeEach(async () => {
        await World.clear();
        world = new World(true);
        for (const name of ["Beds", "Seeds", "Pots"]) {
            world.api.changeOnDisk(REPO, `${name}.md`, `Words of ${name}.`);
        }
        world.api.changeOnDisk(REPO, "art/page.html", "<p>Clock</p>");
        world.api.changeOnDisk(REPO, "art/plan.html", "<p>Plan</p>");
        mockInvoke({
            artifact_access: () => ({ url: "about:blank", external: false, restart: false }),
            artifact_storage_all: () => ({}),
        });
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
            this: HTMLElement,
        ) {
            return this.classList.contains("content") ? 1008 : 1180;
        });
        under = null;
        document.elementFromPoint = () => under;
    });

    afterEach(() => {
        TabDrag.shared.end();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("opens the menu of a tab when a held finger leaves without a move", async () => {
        await show();

        await hold("Beds");
        expect(menu()).toBeNull();
        expect(slot("Beds")).toHaveClass("lifted");
        await send(tab("Beds"), "pointermove", 40, 29);
        expect(area()).toBeNull();
        await leave("Beds", 40, 29);
        await fireEvent(tab("Beds"), Pointer.click());

        expect(screen.getByRole("menuitem", { name: "Open beside" })).toBeInTheDocument();
        expect(slot("Beds")).not.toHaveClass("lifted");
        expect(pathOf(state().activeId!)).toBe("Pots.md");
    });

    it.each([
        ["left", 349, ["Beds.md", "Pots.md"]],
        ["right", 851, ["Pots.md", "Beds.md"]],
    ])("puts a tab that is dragged to the %s quarter on that side", async (side, x, expected) => {
        await show();

        await hold("Beds");
        await over("Beds", x);
        expect(dotted()).toHaveClass(side);
        await leave("Beds", x);

        await waitFor(() => expect(sides()).toEqual(expected));
        expect(area()).toBeNull();
        expect(menu()).toBeNull();
    });

    it("does nothing for a drop in the middle", async () => {
        await show();

        await hold("Beds");
        await over("Beds", 349);
        await send(tab("Beds"), "pointermove", 600, 200);
        expect(dotted()).toBeNull();
        await leave("Beds", 600);
        await world.services.tabs.saved();

        expect(sides()).toBeNull();
        expect(area()).toBeNull();
        expect(menu()).toBeNull();
    });

    it("shows no side for a finger that is not over the page", async () => {
        await show();

        await hold("Beds");
        await over("Beds", 200);
        under = document.body;
        await send(tab("Beds"), "pointermove", 200, 200);
        expect(dotted()).toBeNull();
        await leave("Beds", 200);
        await world.services.tabs.saved();

        expect(sides()).toBeNull();
    });

    it("moves a tab in the row when it is dropped on another tab", async () => {
        await show();

        await hold("Pots");
        await send(tab("Pots"), "pointermove", 20, 20);
        under = tab("Beds");
        await send(tab("Pots"), "pointermove", 10, 20);
        await leave("Pots", 10, 20);

        await waitFor(() => expect(order()).toEqual(["Pots.md", "Beds.md", "Seeds.md"]));
        expect(sides()).toBeNull();
        expect(area()).toBeNull();
    });

    it("keeps the lift of a tab that changes while it is dragged", async () => {
        await show();

        await hold("Beds");
        await over("Beds", 200);
        await world.services.tabs.pin(idOf("Beds.md"), true);
        await tick();
        under = measure();
        await send(tab("Beds"), "pointermove", 200, 200);
        await leave("Beds", 200);

        await waitFor(() => expect(sides()).toEqual(["Beds.md", "Pots.md"]));
    });

    it("leaves nothing behind when the pointer is taken away", async () => {
        await show();

        await hold("Beds");
        await over("Beds", 200);
        await send(tab("Beds"), "pointercancel", 200, 200);

        expect(area()).toBeNull();
        expect(dotted()).toBeNull();
        expect(slot("Beds")).not.toHaveClass("lifted");
        await leave("Beds", 200);
        await world.services.tabs.saved();
        expect(sides()).toBeNull();
        expect(menu()).toBeNull();
    });

    it("lifts nothing for a finger that moves before the hold", async () => {
        await show();
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        await send(tab("Beds"), "pointerdown", 40, 20);
        await send(tab("Beds"), "pointermove", 70, 20);
        await vi.advanceTimersByTimeAsync(600);
        await send(tab("Beds"), "pointermove", 200, 200);

        expect(slot("Beds")).not.toHaveClass("lifted");
        expect(area()).toBeNull();
        await leave("Beds", 200);
        expect(menu()).toBeNull();
    });

    it("starts no drag of the system for a finger, and one for a mouse again", async () => {
        await show();
        expect(slot("Beds")).toHaveAttribute("draggable", "false");

        await send(tab("Beds"), "pointerdown", 40, 20);
        expect(slot("Beds")).toHaveAttribute("draggable", "false");
        await send(tab("Beds"), "pointerup", 40, 20);

        await send(tab("Beds"), "pointerdown", 40, 20, { pointerType: "mouse" });
        expect(slot("Beds")).toHaveAttribute("draggable", "true");
    });

    it("is draggable again when a mouse comes over a tab after a finger", async () => {
        await show();

        await send(tab("Beds"), "pointerdown", 40, 20);
        await send(tab("Beds"), "pointerup", 40, 20);
        await fireEvent(
            slot("Seeds"),
            Pointer.event("pointerenter", 9, 9, { pointerType: "mouse" }),
        );

        expect(slot("Seeds")).toHaveAttribute("draggable", "true");
    });

    it("opens the menu by a right click and lifts nothing for a held mouse", async () => {
        await show();
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        await send(tab("Beds"), "pointerdown", 40, 20, { pointerType: "mouse" });
        await vi.advanceTimersByTimeAsync(600);
        expect(slot("Beds")).not.toHaveClass("lifted");
        vi.useRealTimers();

        await fireEvent.contextMenu(tab("Beds"));

        expect(await screen.findByRole("menuitem", { name: "Open beside" })).toBeInTheDocument();
    });

    it("puts the tab in use on a side, with the tab before it beside", async () => {
        await show();

        await hold("Pots");
        await over("Pots", 200);
        expect(dotted()).toHaveTextContent("Open on the left");
        await leave("Pots", 200);

        await waitFor(() => expect(sides()).toEqual(["Pots.md", "Seeds.md"]));
    });

    it("does on the close button what a mouse does there", async () => {
        await show();
        const close = () => screen.getByRole("button", { name: "Close Pots" });
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        await send(close(), "pointerdown", 40, 20);
        await vi.advanceTimersByTimeAsync(600);
        expect(slot("Pots")).not.toHaveClass("lifted");
        await send(close(), "pointerup", 40, 20);
        vi.useRealTimers();
        await fireEvent.contextMenu(close());
        expect(menu()).toBeNull();
        await fireEvent(close(), Pointer.click());

        await waitFor(() => expect(tabs()).toHaveLength(2));
    });

    describe("a file of the list", () => {
        const row = (path: string) =>
            document.querySelector<HTMLElement>(`[role="treeitem"][data-path="${path}"]`)!;
        const strip = (side: string) => screen.getByTestId(`split-strip-${side}`);
        const label = () => screen.queryByTestId("drag-label");

        const rows = async () => {
            await world.services.tree.load(REPO);
            await show();
            await waitFor(() => expect(row("Beds.md")).not.toBeNull());
        };

        // A finger lifts the row and carries it to `x` over the page.
        const carry = async (path: string, x: number, at?: () => Element) => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            await send(row(path), "pointerdown", 40, 200);
            await vi.advanceTimersByTimeAsync(500);
            // The first move shows the edges.
            await send(row(path), "pointermove", 60, 200);
            measure();
            under = at ? at() : strip(x < 600 ? "left" : "right");
            await send(row(path), "pointermove", x, 200);
        };

        const drop = async (path: string, x: number) => {
            await send(row(path), "pointerup", x, 200);
            vi.useRealTimers();
        };

        it.each([
            ["left", 224, ["Beds.md", "Pots.md"]],
            ["right", 976, ["Pots.md", "Beds.md"]],
        ])("opens on the %s side from the outer eighth", async (side, x, expected) => {
            await rows();

            await carry("Beds.md", x);
            expect(dotted()).toHaveClass(side);
            expect(dotted()).toHaveTextContent(`Open on the ${side}`);
            expect(label()).not.toHaveTextContent("to ");
            await drop("Beds.md", x);

            await waitFor(() => expect(sides()).toEqual(expected));
            expect(area()).toBeNull();
            expect(label()).toBeNull();
        });

        it("takes nothing further in than the edge", async () => {
            await rows();

            await carry("Beds.md", 226);
            expect(dotted()).toBeNull();
            await drop("Beds.md", 226);
            await world.services.tabs.saved();

            expect(sides()).toBeNull();
            expect(area()).toBeNull();
        });

        it("does for the file in use what a drag of its tab does", async () => {
            await rows();

            await carry("Pots.md", 1090);
            await drop("Pots.md", 1090);

            await waitFor(() => expect(sides()).toEqual(["Seeds.md", "Pots.md"]));
        });

        it("closes a list that lies over the page", async () => {
            vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
                this: HTMLElement,
            ) {
                return this.classList.contains("content") ? 796 : 820;
            });
            await world.services.tree.load(REPO);
            await show();
            await fireEvent.click(screen.getByRole("button", { name: "Sidebar" }));
            await waitFor(() => expect(row("Beds.md")).not.toBeNull());
            // The dark layer beside the list would take the drop.
            const dark = () => document.querySelector(".scrim");
            expect(dark()).not.toBeNull();

            await carry("Beds.md", 1090);
            expect(dark()).toBeNull();
            await drop("Beds.md", 1090);

            await waitFor(() => expect(row("Beds.md")).toBeNull());
            expect(sides()).toEqual(["Pots.md", "Beds.md"]);
        });

        it("leaves no edge after a cancelled pointer, and the next drag works", async () => {
            await rows();

            await carry("Beds.md", 1090);
            await send(row("Beds.md"), "pointercancel", 1090, 200);
            expect(area()).toBeNull();
            vi.useRealTimers();
            await world.services.tabs.saved();
            expect(sides()).toBeNull();

            await carry("Beds.md", 1090);
            await drop("Beds.md", 1090);

            await waitFor(() => expect(sides()).toEqual(["Pots.md", "Beds.md"]));
        });
    });

    describe("a press in an artifact", () => {
        const page = (path: string) => ({ kind: "artifact" as const, repoId: REPO, path });

        // As the script in the frame posts it.
        const press = async (source: unknown, data: unknown = { folium: "press" }) => {
            const event = new MessageEvent("message", { data });
            Object.defineProperty(event, "source", { value: source });
            window.dispatchEvent(event);
            await world.services.tabs.saved();
        };

        // Clock on the left, Plan on the right and in use.
        const pages = async () => {
            await start();
            await world.services.tabs.open(page("art/page.html"));
            await world.services.tabs.beside(page("art/plan.html"), "right");
            const clock = (await screen.findByTitle("page.html")) as HTMLIFrameElement;
            const plan = (await screen.findByTitle("plan.html")) as HTMLIFrameElement;
            const { left, right } = state().split!;
            return { clock, plan, left, right };
        };

        it("chooses the side of the frame that tells of it", async () => {
            const { clock, plan, left, right } = await pages();

            await press(clock.contentWindow);
            expect(state().activeId).toBe(left);

            await press(plan.contentWindow);
            expect(state().activeId).toBe(right);
        });

        it("takes no press for one second after a key in the page", async () => {
            const { clock, left, right } = await pages();
            vi.useFakeTimers({ toFake: ["Date"] });
            await fireEvent.keyDown(document.body, { key: "a" });

            vi.advanceTimersByTime(999);
            await press(clock.contentWindow);
            expect(state().activeId).toBe(right);

            vi.advanceTimersByTime(1);
            await press(clock.contentWindow);
            expect(state().activeId).toBe(left);
        });

        it("takes no press from another window and no other message", async () => {
            const { clock, right } = await pages();
            const stray = document.body.appendChild(document.createElement("iframe"));

            await press(window);
            await press(stray.contentWindow);
            await press(null);
            await press(clock.contentWindow, null);
            await press(clock.contentWindow, { folium: "external" });

            expect(state().activeId).toBe(right);
            stray.remove();
        });

        it("does nothing without a split", async () => {
            await start();
            await world.services.tabs.open(page("art/page.html"));
            const frame = (await screen.findByTitle("page.html")) as HTMLIFrameElement;
            const select = vi.spyOn(TabManager.prototype, "select");

            await press(frame.contentWindow);

            expect(select).not.toHaveBeenCalled();
        });

        // A press in a page of an iPad does not always move the focus to its frame.
        it("stays with the pressed side while the other frame keeps the focus", async () => {
            const { clock, plan, left } = await pages();
            // The mock holds the focus, as an engine that does not let go of a frame would.
            vi.spyOn(document, "activeElement", "get").mockReturnValue(plan);
            vi.useFakeTimers();
            await fireEvent.blur(window);

            await press(clock.contentWindow);
            await vi.advanceTimersByTimeAsync(1000);

            expect(state().activeId).toBe(left);
        });
    });
});
