import { fireEvent, render, screen } from "@testing-library/svelte";
import { writable } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OverlayHost from "../../components/overlay/OverlayHost.svelte";
import type { MenuEntry } from "../../js/app/overlay/Menu";
import { Overlays } from "../../js/app/overlay/Overlays";

describe("a menu whose lines change while it is open", () => {
    const picked = vi.fn();
    // Two folders can have one name, and a count that is read changes what is spoken.
    const line = (key: string, label: string, spoken = label): MenuEntry => ({
        key,
        label,
        spoken,
        icon: "folder",
        pick: () => picked(key),
    });
    const named = (name: string) => screen.getByRole("menuitem", { name });
    let overlays: Overlays;
    let lines = writable<MenuEntry[]>([]);

    beforeEach(() => {
        picked.mockClear();
        overlays = new Overlays();
        lines = writable([line("a", "Beds", "Beds, in A"), line("b", "Beds", "Beds, in B")]);
        render(OverlayHost, { overlays });
        overlays.contextMenu.follow(new MouseEvent("contextmenu"), "Folder", lines);
    });

    const insert = async () => {
        lines.set([
            line("new", "Ash"),
            line("a", "Beds", "Beds, in A, 2 files"),
            line("b", "Beds", "Beds, in B, 3 files"),
        ]);
        await vi.waitFor(() => expect(named("Ash")).toBeInTheDocument());
    };

    it("keeps the focus on its line, also when the name is not its own", async () => {
        named("Beds, in B").focus();
        await insert();

        await vi.waitFor(() => expect(document.activeElement).toBe(named("Beds, in B, 3 files")));
        await fireEvent.click(document.activeElement!);
        expect(picked).toHaveBeenCalledExactlyOnceWith("b");
    });

    it("chooses nothing when another line is under the finger at the release", async () => {
        await fireEvent.pointerDown(named("Beds, in B"));
        await insert();
        await fireEvent.click(named("Beds, in A, 2 files"), { detail: 1 });

        expect(picked).not.toHaveBeenCalled();
        expect(screen.getByRole("menu", { name: "Folder" })).toBeInTheDocument();
    });

    it("chooses the line that was pressed and released", async () => {
        await insert();
        await fireEvent.pointerDown(named("Ash"));
        await fireEvent.click(named("Ash"), { detail: 1 });

        expect(picked).toHaveBeenCalledExactlyOnceWith("new");
    });
});
