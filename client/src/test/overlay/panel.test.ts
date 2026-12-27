import { fireEvent, render, screen } from "@testing-library/svelte";
import { createRawSnippet, tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OverlayHost from "../../components/overlay/OverlayHost.svelte";
import { Overlays } from "../../js/app/overlay/Overlays";

describe("panel", () => {
    let overlays: Overlays;
    let row: HTMLButtonElement;

    const content = createRawSnippet(() => ({
        render: () => `<div><input aria-label="Folder"><button type="button">Go</button></div>`,
    }));

    beforeEach(() => {
        overlays = new Overlays();
        render(OverlayHost, { props: { overlays } });
        row = document.body.appendChild(document.createElement("button"));
        row.focus();
    });

    afterEach(() => row.remove());

    async function open(onclose?: () => void) {
        overlays.panel.open({ label: "Clone", content, onclose });
        await tick();
    }

    async function escape() {
        await fireEvent.keyDown(document.activeElement!, { key: "Escape" });
        await tick();
    }

    it("is a modal dialog that takes the focus and holds Tab", async () => {
        await open();
        const dialog = screen.getByRole("dialog", { name: "Clone" });
        expect(dialog).toHaveAttribute("aria-modal", "true");
        expect(document.activeElement).toBe(screen.getByRole("textbox"));
        const last = screen.getByRole("button", { name: "Go" });
        last.focus();
        await fireEvent.keyDown(last, { key: "Tab" });
        expect(document.activeElement).toBe(screen.getByRole("textbox"));
    });

    it.each([
        ["Escape", () => escape()],
        [
            "a click outside",
            async () => {
                const scrim = document.querySelector("[data-scrim]")!;
                await fireEvent.pointerDown(scrim);
                await fireEvent.click(scrim);
                await tick();
            },
        ],
        [
            "close()",
            async () => {
                overlays.panel.close();
                await tick();
            },
        ],
    ])("closes on %s and returns the focus", async (_, leave) => {
        const onclose = vi.fn();
        await open(onclose);
        await leave();
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(document.activeElement).toBe(row);
        expect(onclose).toHaveBeenCalledOnce();
    });

    it("is one at a time with menus and questions", async () => {
        const onclose = vi.fn();
        await open(onclose);
        overlays.contextMenu.open(new MouseEvent("contextmenu"), "Note", [
            { label: "Rename", icon: "pencil" },
        ]);
        await tick();
        expect(screen.queryByRole("menu")).toBeNull();
        const answer = overlays.confirm.ask({ title: "Sure?", body: "", action: "Yes" });
        await tick();
        expect(onclose).toHaveBeenCalledOnce();
        expect(screen.queryByRole("dialog")).toBeNull();
        await open();
        await expect(answer).resolves.toBe(false);
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });
});
