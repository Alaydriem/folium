import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DragLabel from "../../components/shell/DragLabel.svelte";
import FileTree from "../../components/shell/FileTree.svelte";
import { TreeDrag } from "../../js/app/files/TreeDrag";
import { FakeApi } from "../fake_api";
import { Pointer } from "../overlay/pointer";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;

describe("a row of the file list under a finger", () => {
    let world: World;
    // What lies under the finger, which the page of a test cannot tell by itself.
    let under: Element | null;

    const row = (name: string) => screen.getByRole("treeitem", { name });
    const list = () => screen.getByRole("tree", { name: /^Files/ });
    const label = () => screen.queryByTestId("drag-label");
    const menu = () => get(world.services.overlays.store.menu);
    const open = () => get(world.services.tree.openFolders)[REPO] ?? [];
    const paths = async () => (await world.api.listTree(REPO)).map((entry) => entry.path);
    const wait = async (ms: number) => {
        vi.advanceTimersByTime(ms);
        await tick();
    };
    const send = async (name: string, type: string, x: number, y: number) => {
        const event = Pointer.event(type, x, y);
        row(name).dispatchEvent(event);
        await tick();
        return event;
    };
    const hold = async (name: string) => {
        await send(name, "pointerdown", 40, 200);
        await wait(500);
    };
    const dragTo = async (over: Element | null, x = 60, y = 300) => {
        under = over;
        await send("Water plan", "pointermove", x, y);
    };

    const show = async (...folders: string[]) => {
        await world.services.tree.start();
        await world.services.repos.start();
        await world.services.tree.load(REPO);
        for (const folder of folders) world.services.tree.toggle(REPO, folder, true);
        render(DragLabel);
        const shown = render(FileTree, { props: { services: world.services, repoId: REPO } });
        vi.useFakeTimers({
            toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
        });
        return shown;
    };

    beforeEach(async () => {
        await World.clear();
        world = new World();
        world.api.changeOnDisk(REPO, "Beds/Water plan.md", "");
        world.api.changeOnDisk(REPO, "Plants/Climbers/Ivy.md", "");
        under = null;
        document.elementFromPoint = () => under;
    });

    afterEach(() => {
        TreeDrag.shared.end();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("hold_and_let_go_opens_the_menu", async () => {
        await show("Beds");

        await hold("Water plan");
        expect(menu()).toBeNull();
        expect(row("Water plan")).toHaveClass("lifted");
        await send("Water plan", "pointermove", 40, 209);
        expect(label()).not.toBeInTheDocument();

        await send("Water plan", "pointerup", 40, 209);
        expect(menu()).not.toBeNull();
        expect(row("Water plan")).not.toHaveClass("lifted");
    });

    it("hold_and_move_drags", async () => {
        const opened = vi.spyOn(world.services.tabs, "open");
        await show("Beds", "Plants");

        await hold("Water plan");
        await dragTo(row("Climbers"));
        expect(row("Water plan")).toHaveClass("moving");
        expect(row("Water plan")).not.toHaveClass("lifted");
        expect(label()).toHaveTextContent("to Climbers");
        expect(row("Climbers")).toHaveClass("takes");
        // The label stands above the finger.
        expect(parseFloat(label()!.style.top)).toBeLessThan(300);

        await send("Water plan", "pointerup", 60, 300);
        await fireEvent(row("Water plan"), Pointer.click());
        vi.useRealTimers();

        await waitFor(async () => expect(await paths()).toContain("Plants/Climbers/Water plan.md"));
        expect(menu()).toBeNull();
        expect(opened).not.toHaveBeenCalled();
        expect(label()).not.toBeInTheDocument();
    });

    it("a_scroll_is_no_hold", async () => {
        await show("Beds");

        await send("Water plan", "pointerdown", 40, 200);
        await send("Water plan", "pointermove", 40, 215);
        await wait(600);
        await send("Water plan", "pointerup", 40, 260);

        expect(menu()).toBeNull();
        expect(row("Water plan")).not.toHaveClass("lifted");
        expect(row("Water plan")).not.toHaveClass("moving");
        expect(label()).not.toBeInTheDocument();
    });

    it("a_cancel_puts_it_back", async () => {
        await show("Beds", "Plants");

        await hold("Water plan");
        await send("Water plan", "pointercancel", 40, 200);
        expect(row("Water plan")).not.toHaveClass("lifted");

        await hold("Water plan");
        await dragTo(row("Climbers"));
        await send("Water plan", "pointercancel", 60, 300);
        vi.useRealTimers();

        expect(row("Water plan")).not.toHaveClass("moving");
        expect(row("Climbers")).not.toHaveClass("takes");
        expect(label()).not.toBeInTheDocument();
        expect(menu()).toBeNull();
        expect(await paths()).toContain("Beds/Water plan.md");
    });

    it("ends the drag when sync takes the dragged row away", async () => {
        await show("Beds", "Plants");
        await hold("Water plan");
        await dragTo(row("Climbers"));
        vi.useRealTimers();

        await world.api.deleteEntry(REPO, "Beds/Water plan.md");

        await waitFor(() => expect(label()).not.toBeInTheDocument());
        expect(row("Climbers")).not.toHaveClass("takes");
    });

    it("opens a folder that the finger waits on, and names the row that is under it then", async () => {
        await show("Beds");
        await hold("Water plan");

        await dragTo(row("Plants"));
        await wait(700);
        expect(open()).toContain("Plants");

        // A way off the list closes it again.
        await dragTo(document.body);
        expect(open()).not.toContain("Plants");
        expect(label()).not.toHaveTextContent("to ");

        await send("Water plan", "pointercancel", 60, 300);
    });

    it("scrolls at the edge, and asks again what is under the finger that rests", async () => {
        await show("Beds", "Plants");
        list().getBoundingClientRect = () => new DOMRect(0, 0, 250, 300);
        await hold("Water plan");

        await dragTo(row("Plants"), 60, 295);
        await wait(160);
        expect(list().scrollTop).toBeGreaterThan(0);
        under = row("Climbers");
        await fireEvent.scroll(list());
        await tick();
        expect(label()).toHaveTextContent("to Climbers");

        await send("Water plan", "pointercancel", 60, 295);
    });

    it("takes the top of the notebook below the rows", async () => {
        await show("Beds");
        await hold("Water plan");

        await dragTo(list());
        expect(label()).toHaveTextContent("to the top of the notebook");
        await send("Water plan", "pointerup", 60, 300);
        vi.useRealTimers();

        await waitFor(async () => expect(await paths()).toContain("Water plan.md"));
    });

    it("has the drag of the browser only for a press with the mouse", async () => {
        await show("Beds");
        const press = (pointerType: string) =>
            fireEvent(row("Water plan"), Pointer.event("pointerdown", 1, 1, { pointerType }));

        await press("mouse");
        expect(row("Water plan").draggable).toBe(true);
        await press("touch");
        expect(row("Water plan").draggable).toBe(false);
    });
});
