import { fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ScrollHandle from "../../components/phone/ScrollHandle.svelte";

describe("the scroll handle of a phone", () => {
    let scroller: HTMLDivElement;
    let row: HTMLButtonElement;
    let opened: number;

    beforeEach(() => {
        vi.useFakeTimers();
        scroller = document.createElement("div");
        row = document.createElement("button");
        opened = 0;
        row.addEventListener("click", () => opened++);
        scroller.append(row);
        document.body.append(scroller);
    });

    afterEach(() => {
        vi.useRealTimers();
        scroller.remove();
    });

    // The view is 400px high, and the list this many views long.
    const long = (views: number) => {
        Object.defineProperty(scroller, "clientHeight", { value: 400, configurable: true });
        Object.defineProperty(scroller, "scrollHeight", {
            value: 400 * views,
            configurable: true,
        });
    };

    const show = async (views: number) => {
        long(views);
        render(ScrollHandle, { props: { scroller } });
        await tick();
        await fireEvent.scroll(scroller);
    };

    const handle = () => screen.queryByRole("scrollbar");

    it("shows none in a list of three screens or less", async () => {
        await show(3);

        expect(handle()).toBeNull();
    });

    it("shows while the list scrolls and a moment after", async () => {
        await show(10);
        expect(handle()).toBeInTheDocument();

        await vi.advanceTimersByTimeAsync(1400);
        expect(handle()).toBeInTheDocument();
        await vi.advanceTimersByTimeAsync(200);
        expect(handle()).toBeNull();
    });

    it("scrolls to the end with a drag to the lower end", async () => {
        await show(10);

        await fireEvent.pointerDown(handle()!, { clientY: 0, pointerId: 1 });
        await fireEvent.pointerMove(handle()!, { clientY: 5000, pointerId: 1 });

        expect(scroller.scrollTop).toBe(400 * 9);
        await fireEvent.pointerMove(handle()!, { clientY: -5000, pointerId: 1 });
        expect(scroller.scrollTop).toBe(0);
    });

    it("stays while it is held, and goes after it is let go", async () => {
        await show(10);

        await fireEvent.pointerDown(handle()!, { clientY: 0, pointerId: 1 });
        await vi.advanceTimersByTimeAsync(5000);
        expect(handle()).toBeInTheDocument();
        await fireEvent.pointerUp(handle()!, { pointerId: 1 });
        await vi.advanceTimersByTimeAsync(1600);

        expect(handle()).toBeNull();
    });

    const scrollTo = async (views: number) => {
        long(views);
        await fireEvent.scroll(scroller);
    };

    it("goes again after a list got short while the handle was held", async () => {
        await show(10);
        await fireEvent.pointerDown(handle()!, { clientY: 0, pointerId: 1 });
        await scrollTo(2);
        expect(handle()).toBeNull();

        await scrollTo(10);
        await vi.advanceTimersByTimeAsync(1600);

        expect(handle()).toBeNull();
    });

    it("goes after the system takes the touch away", async () => {
        await show(10);

        await fireEvent.pointerDown(handle()!, { clientY: 0, pointerId: 1 });
        await fireEvent.pointerCancel(handle()!, { pointerId: 1 });
        await vi.advanceTimersByTimeAsync(1600);

        expect(handle()).toBeNull();
    });

    it("names the list that it scrolls", async () => {
        scroller.id = "files-list";
        await show(10);

        expect(handle()).toHaveAttribute("aria-controls", "files-list");
    });

    it("opens no row under it", async () => {
        await show(10);

        expect(scroller.contains(handle())).toBe(false);
        await fireEvent.pointerDown(handle()!, { clientY: 0, pointerId: 1 });
        await fireEvent.pointerUp(handle()!, { pointerId: 1 });
        await fireEvent.click(handle()!);

        expect(opened).toBe(0);
    });
});
