import { fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OverlayHost from "../../components/overlay/OverlayHost.svelte";
import { MENU_DIVIDER, type MenuEntry } from "../../js/app/overlay/Menu";
import { Overlays } from "../../js/app/overlay/Overlays";
import { Pointer } from "./pointer";

const picked = vi.fn();

const entries: MenuEntry[] = [
    { label: "Open in new tab", icon: "tab", pick: () => picked("open") },
    { label: "Delete", icon: "trash", danger: true, pick: () => picked("delete") },
    MENU_DIVIDER,
    { label: "Rename", icon: "pencil", pick: () => picked("rename") },
    {
        label: "Move to",
        icon: "folder",
        submenu: [{ label: "Inbox", icon: "inbox", pick: () => picked("inbox") }],
    },
    { label: "Pin", icon: "pin", on: true },
];

describe("context menu", () => {
    let overlays: Overlays;
    let row: HTMLButtonElement;
    let width: number;

    beforeEach(() => {
        width = 1200;
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
        vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
        overlays = new Overlays();
        render(OverlayHost, { props: { overlays } });
        row = document.body.appendChild(document.createElement("button"));
        row.focus();
    });

    afterEach(() => {
        row.remove();
        vi.restoreAllMocks();
    });

    async function open(event: Event = new MouseEvent("contextmenu", { cancelable: true })) {
        row.addEventListener(
            event.type,
            (e) => overlays.contextMenu.open(e as MouseEvent, "Note", entries),
            { once: true },
        );
        row.dispatchEvent(event);
        await tick();
    }

    const label = () => document.activeElement?.textContent?.trim();

    async function key(name: string) {
        await fireEvent.keyDown(document.activeElement!, { key: name });
        await tick();
    }

    it("prevents the browser menu only when it opens one", async () => {
        const event = new MouseEvent("contextmenu", { cancelable: true });
        overlays.contextMenu.open(event, "Note", []);
        expect(event.defaultPrevented).toBe(false);
        const real = new MouseEvent("contextmenu", { cancelable: true });
        await open(real);
        expect(real.defaultPrevented).toBe(true);
        expect(screen.getByRole("menu")).toBeInTheDocument();
    });

    it("puts the red item last", async () => {
        await open();
        const items = [...screen.getByRole("menu").querySelectorAll('[role^="menuitem"]')];
        expect(items.at(-1)).toHaveTextContent("Delete");
        expect(screen.getByRole("menuitemcheckbox")).toHaveAttribute("aria-checked", "true");
    });

    it("moves with arrows, Home, End and a typed letter", async () => {
        await open();
        expect(label()).toContain("Open in new tab");
        await key("ArrowDown");
        expect(label()).toContain("Rename");
        await key("End");
        expect(label()).toContain("Delete");
        await key("ArrowDown");
        expect(label()).toContain("Open in new tab");
        await key("m");
        expect(label()).toContain("Move to");
        await key("Home");
        expect(label()).toContain("Open in new tab");
        await key("ArrowUp");
        expect(label()).toContain("Delete");
    });

    it("closes on Escape and returns the focus", async () => {
        await open();
        await key("Escape");
        expect(screen.queryByRole("menu")).toBeNull();
        expect(document.activeElement).toBe(row);
    });

    it("closes on a press outside", async () => {
        await open();
        await fireEvent.pointerDown(document.body);
        await tick();
        expect(screen.queryByRole("menu")).toBeNull();
    });

    it("runs the picked item and closes", async () => {
        await open();
        await fireEvent.click(screen.getByRole("menuitem", { name: /Rename/ }));
        await tick();
        expect(picked).toHaveBeenCalledWith("rename");
        expect(screen.queryByRole("menu")).toBeNull();
        expect(document.activeElement).toBe(row);
    });

    it.each([
        ["the Menu key", { key: "ContextMenu" }],
        ["Shift+F10", { key: "F10", shiftKey: true }],
    ])("opens at the focused row with %s", async (_, init) => {
        row.getBoundingClientRect = () => new DOMRect(40, 60, 200, 30);
        await open(new KeyboardEvent("keydown", { ...init, cancelable: true }));
        const menu = screen.getByRole("menu");
        expect(menu.style.left).toBe("40px");
        expect(menu.style.top).toBe("90px");
    });

    it("leaves other keys alone", async () => {
        await open(new KeyboardEvent("keydown", { key: "F10", cancelable: true }));
        expect(screen.queryByRole("menu")).toBeNull();
    });

    it("opens and leaves the Move to submenu", async () => {
        await open();
        await key("m");
        await key("ArrowRight");
        expect(label()).toContain("Inbox");
        await key("ArrowLeft");
        expect(label()).toContain("Move to");
        await key("Enter");
        await fireEvent.click(document.activeElement!);
        await tick();
        await fireEvent.click(screen.getByRole("menuitem", { name: /Inbox/ }));
        await tick();
        expect(picked).toHaveBeenCalledWith("inbox");
        expect(screen.queryByRole("menu")).toBeNull();
    });

    it("is a bottom sheet in a narrow container and holds the focus", async () => {
        width = 390;
        await open();
        const sheet = screen.getByRole("dialog");
        expect(sheet).toHaveAttribute("aria-modal", "true");
        expect(sheet).toContainElement(document.activeElement as HTMLElement);
        await key("End");
        await key("Tab");
        expect(sheet).toContainElement(document.activeElement as HTMLElement);
        row.focus();
        await fireEvent.keyDown(row, { key: "Tab" });
        expect(sheet).toContainElement(document.activeElement as HTMLElement);
    });

    it("shows the submenu inside the sheet", async () => {
        width = 390;
        await open();
        await fireEvent.click(screen.getByRole("menuitem", { name: /Move to/ }));
        await tick();
        expect(screen.getAllByRole("menu")).toHaveLength(1);
        expect(screen.getByRole("menuitem", { name: /Inbox/ })).toBeInTheDocument();
        await key("Escape");
        expect(screen.getByRole("menuitem", { name: /Rename/ })).toBeInTheDocument();
    });

    it("tells the caller when it closes and when another menu replaces it", async () => {
        const first = vi.fn();
        const second = vi.fn();
        const event = () => new MouseEvent("contextmenu", { cancelable: true });
        overlays.contextMenu.open(event(), "One", entries, { onclose: first });
        overlays.contextMenu.open(event(), "Two", entries, { onclose: second });
        expect(first).toHaveBeenCalledOnce();
        expect(second).not.toHaveBeenCalled();
        overlays.contextMenu.close();
        expect(second).toHaveBeenCalledOnce();
    });

    it("names the row that leaves a submenu in a sheet", async () => {
        width = 390;
        await open();
        await fireEvent.click(screen.getByRole("menuitem", { name: "Move to" }));
        await tick();
        await fireEvent.click(screen.getByRole("menuitem", { name: "Back from Move to" }));
        await tick();
        expect(screen.getByRole("menuitem", { name: "Rename" })).toBeInTheDocument();
    });

    it("does nothing for a disabled item and stays open", async () => {
        const pick = vi.fn();
        overlays.contextMenu.open(new MouseEvent("contextmenu"), "Note", [
            { label: "Paste", icon: "paste", disabled: true, pick },
            MENU_DIVIDER,
            { label: "Move to", icon: "folder", submenu: [] },
        ]);
        await tick();
        const item = screen.getByRole("menuitem", { name: "Paste" });

        await fireEvent.click(item);

        expect(item).toHaveAttribute("aria-disabled", "true");
        expect(pick).not.toHaveBeenCalled();
        expect(screen.getByRole("separator")).toBeInTheDocument();
        expect(screen.getByRole("menuitem", { name: "Move to" })).toHaveAttribute(
            "aria-haspopup",
            "menu",
        );
    });

    it("announces a section as a group", async () => {
        overlays.contextMenu.open(new MouseEvent("contextmenu"), "Devices", [
            { section: "Inputs" },
            { label: "One", icon: "note" },
            MENU_DIVIDER,
            { label: "Two", icon: "note" },
        ]);
        await tick();
        const group = screen.getByRole("group", { name: "Inputs" });
        expect(group).toContainElement(screen.getByRole("menuitem", { name: "One" }));
        expect(group).not.toContainElement(screen.getByRole("menuitem", { name: "Two" }));
    });

    it.each([1200, 390])("keeps the browser menu off itself at %i px", async (narrow) => {
        width = narrow;
        await open();
        const targets = [screen.getByRole("menu"), document.querySelector("[data-scrim]")];
        for (const target of targets.filter((t) => t !== null)) {
            const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
            target.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(true);
        }
    });

    it("closes a popover when the window changes size", async () => {
        await open();
        await fireEvent(window, new Event("resize"));
        await tick();
        expect(screen.queryByRole("menu")).toBeNull();
    });

    it("dismisses a sheet that is dragged down", async () => {
        width = 390;
        await open();
        const sheet = screen.getByRole("dialog");
        await fireEvent(sheet, Pointer.event("pointerdown", 100, 500));
        await fireEvent(sheet, Pointer.event("pointermove", 100, 650));
        await fireEvent(sheet, Pointer.event("pointerup", 100, 650));
        await tick();
        expect(screen.queryByRole("menu")).toBeNull();
    });

    it("leaves no listener after it closes", async () => {
        const add = vi.spyOn(document, "addEventListener");
        const remove = vi.spyOn(document, "removeEventListener");
        await open();
        await key("Escape");
        for (const [type, listener] of add.mock.calls) {
            expect(remove.mock.calls.some((c) => c[0] === type && c[1] === listener)).toBe(true);
        }
    });
});
