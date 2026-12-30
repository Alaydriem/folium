import { render, screen } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Backlink from "../../../components/look/rows/Backlink.svelte";
import FileRow from "../../../components/look/rows/FileRow.svelte";
import MenuItem from "../../../components/look/rows/MenuItem.svelte";
import NavItem from "../../../components/look/rows/NavItem.svelte";
import PageTab from "../../../components/look/rows/PageTab.svelte";
import SyncLine from "../../../components/look/rows/SyncLine.svelte";

describe("NavItem", () => {
    it("marks the page that is shown", () => {
        render(NavItem, { label: "Files", selected: true });

        expect(screen.getByRole("button", { name: "Files" })).toHaveAttribute(
            "aria-current",
            "page",
        );
    });
});

describe("PageTab", () => {
    it("is a tab with a close button of its own", async () => {
        const onselect = vi.fn();
        const onclose = vi.fn();
        render(PageTab, { label: "Water plan", selected: true, onselect, onclose });

        expect(screen.getByRole("tab", { name: "Water plan" })).toHaveAttribute(
            "aria-selected",
            "true",
        );
        await userEvent.click(screen.getByRole("button", { name: "Close Water plan" }));

        expect(onclose).toHaveBeenCalledOnce();
        expect(onselect).not.toHaveBeenCalled();
    });

    it("has no close button when it is not selected", () => {
        render(PageTab, { label: "Tomato", selected: false });

        expect(screen.queryByRole("button", { name: "Close Tomato" })).toBeNull();
    });
});

describe("MenuItem", () => {
    it("is a menu item named by its label, not by its keys", () => {
        render(MenuItem, { label: "Rename", keys: "F2" });

        expect(screen.getByRole("menuitem", { name: "Rename" })).toHaveAttribute(
            "aria-keyshortcuts",
            "F2",
        );
    });
});

describe("FileRow", () => {
    it("is a tree item that says its level, its choice and whether it is open", () => {
        render(FileRow, {
            label: "Plants",
            folder: true,
            open: true,
            selected: true,
            depth: 1,
            detail: "23",
        });
        const row = screen.getByRole("treeitem", { name: "Plants" });

        expect(row).toHaveAttribute("aria-level", "2");
        expect(row).toHaveAttribute("aria-selected", "true");
        expect(row).toHaveAttribute("aria-expanded", "true");
        expect(row).toHaveAccessibleDescription("23");
    });

    it("has a corner in its arrow where the list stops its steps in", () => {
        const sign = (depth: number, folder: boolean, open = false) => {
            const props = { label: "Basil", arrows: true, depth, folder, open };
            const { container, unmount } = render(FileRow, props);
            const name = container.querySelector<HTMLElement>(".arrow")!.dataset.sign;
            unmount();
            return name;
        };

        expect([sign(5, true), sign(5, true, true), sign(5, false)]).toEqual([
            "right",
            "down",
            undefined,
        ]);
        expect([sign(6, true), sign(9, true, true), sign(6, false)]).toEqual([
            "insideRight",
            "insideDown",
            "inside",
        ]);
    });

    it("opens with the keyboard", async () => {
        const onclick = vi.fn();
        render(FileRow, { label: "Basil", onclick });

        await userEvent.tab();
        await userEvent.keyboard("{Enter}");

        expect(onclick).toHaveBeenCalledOnce();
    });
});

describe("Backlink", () => {
    it("opens the note that links here", async () => {
        const onclick = vi.fn();
        render(Backlink, { title: "Tomato", before: "Follow the ", link: "Water plan", onclick });

        await userEvent.click(screen.getByRole("button", { name: /Tomato/ }));

        expect(onclick).toHaveBeenCalledOnce();
    });
});

describe("SyncLine", () => {
    it("announces a question and offers the settings", async () => {
        const onsettings = vi.fn();
        render(SyncLine, { state: "question", onsettings });

        expect(screen.getByRole("status")).toHaveTextContent("Needs your answer");
        await userEvent.click(screen.getByRole("button", { name: "Settings" }));

        expect(onsettings).toHaveBeenCalledOnce();
    });
});
