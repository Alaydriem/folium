import { fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import OverlayHost from "../../components/overlay/OverlayHost.svelte";
import { MenuTarget, type MenuRequest } from "../../js/app/overlay/MenuTarget";
import { Overlays } from "../../js/app/overlay/Overlays";
import { Pointer } from "./pointer";

describe("menu target", () => {
    afterEach(() => vi.useRealTimers());

    function setUpRow(overlays: Overlays, changes: Partial<MenuRequest> = {}) {
        const row = document.body.appendChild(document.createElement("button"));
        const cleanup = MenuTarget.attach({
            title: "Note",
            entries: [{ label: "Rename", icon: "pencil" }],
            overlays,
            ...changes,
        })(row) as () => void;
        return { row, cleanup };
    }

    function setUp(changes: Partial<MenuRequest> = {}) {
        const overlays = new Overlays();
        render(OverlayHost, { props: { overlays } });
        return { ...setUpRow(overlays, changes), overlays };
    }

    it("opens by right-click, menu key and long press, and stops after cleanup", async () => {
        vi.useFakeTimers();
        const { row, cleanup } = setUp();
        const ways = [
            () => fireEvent.contextMenu(row),
            () => fireEvent.keyDown(row, { key: "F10", shiftKey: true }),
            async () => {
                row.dispatchEvent(Pointer.event("pointerdown", 10, 10));
                vi.advanceTimersByTime(500);
            },
        ];
        for (const way of ways) {
            await way();
            await tick();
            expect(screen.getByRole("menu")).toBeInTheDocument();
            await fireEvent.keyDown(document.activeElement!, { key: "Escape" });
            await tick();
            expect(screen.queryByRole("menu")).toBeNull();
        }
        cleanup();
        await fireEvent.contextMenu(row);
        await tick();
        expect(screen.queryByRole("menu")).toBeNull();
        row.remove();
    });

    it("marks the row while its menu is open and tells the caller", async () => {
        const onclose = vi.fn();
        const { row } = setUp({ onclose });
        await fireEvent.contextMenu(row);
        await tick();
        expect(row).toHaveAttribute("data-menu-open");
        await fireEvent.keyDown(document.activeElement!, { key: "Escape" });
        expect(row).not.toHaveAttribute("data-menu-open");
        expect(onclose).toHaveBeenCalledOnce();
    });

    it("closes its menu when the row goes away, and no other menu", async () => {
        const { row, cleanup, overlays } = setUp();
        await fireEvent.contextMenu(row);
        await tick();
        cleanup();
        await tick();
        expect(screen.queryByRole("menu")).toBeNull();

        const other = setUpRow(overlays);
        const gone = setUpRow(overlays);
        await fireEvent.contextMenu(other.row);
        await tick();
        gone.cleanup();
        await tick();
        expect(screen.getByRole("menu")).toBeInTheDocument();
    });

    it("asks for the entries when the menu opens", async () => {
        let label = "Before";
        const { row } = setUp({ entries: () => [{ label, icon: "pencil" }] });
        label = "After";
        await fireEvent.contextMenu(row);
        await tick();
        expect(screen.getByRole("menuitem", { name: "After" })).toBeInTheDocument();
    });

    it("opens the menu of a row that lifts when the finger leaves", async () => {
        vi.useFakeTimers();
        const lift = { start: vi.fn(), move: vi.fn(), drop: vi.fn(), cancel: vi.fn() };
        const { row, cleanup } = setUp({ lift });

        row.dispatchEvent(Pointer.event("pointerdown", 10, 10));
        vi.advanceTimersByTime(500);
        await tick();
        expect(screen.queryByRole("menu")).toBeNull();

        row.dispatchEvent(Pointer.event("pointerup", 10, 10));
        await tick();
        expect(screen.getByRole("menu")).toBeInTheDocument();
        cleanup();
        row.remove();
    });
});
