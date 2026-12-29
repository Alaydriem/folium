import { render, screen } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { createRawSnippet } from "svelte";
import { describe, expect, it, vi } from "vitest";
import EditBar from "../../../components/look/panels/EditBar.svelte";
import NoteText from "../../../components/look/panels/NoteText.svelte";
import NotePanel from "../../../components/look/panels/NotePanel.svelte";
import PhoneDock from "../../../components/look/panels/PhoneDock.svelte";
import RelationsPanel from "../../../components/look/panels/RelationsPanel.svelte";
import SidePanel from "../../../components/look/panels/SidePanel.svelte";
import PageTab from "../../../components/look/rows/PageTab.svelte";
import TabHost from "./TabHost.svelte";

describe("SidePanel", () => {
    it("is the sidebar with the views to show, one of them pressed", async () => {
        const onview = vi.fn();
        render(SidePanel, { view: "files", onview });

        screen.getByRole("navigation", { name: "Sidebar" });
        screen.getByRole("group", { name: "Show" });
        expect(screen.getByRole("button", { name: "Files" })).toHaveAttribute(
            "aria-pressed",
            "true",
        );
        await userEvent.click(screen.getByRole("button", { name: "Graph" }));

        expect(onview).toHaveBeenCalledWith("graph", expect.anything());
    });
});

describe("TabStrip", () => {
    it("moves to the next tab with the arrow keys and closes with Delete", async () => {
        const onselect = vi.fn();
        const onclosetab = vi.fn();
        render(TabHost, { onselect, onclosetab });
        screen.getByRole("tablist", { name: "Tabs" });

        screen.getByRole("tab", { name: "Water plan" }).focus();
        await userEvent.keyboard("{ArrowRight}");
        expect(screen.getByRole("tab", { name: "Tomato" })).toHaveFocus();
        expect(onselect).toHaveBeenCalledWith("t2");
        await userEvent.keyboard("{Delete}");

        expect(onclosetab).toHaveBeenCalledWith("t2");
    });

    it("has the buttons of the bar by name, with the window buttons only when asked", () => {
        render(TabHost, { onselect: vi.fn(), onclosetab: vi.fn() });

        for (const name of ["Sidebar", "Back", "Forward", "New tab", "Close window"]) {
            screen.getByRole("button", { name });
        }
        expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    });
});

describe("PhoneDock", () => {
    it("marks the view and takes a new idea", async () => {
        const onview = vi.fn();
        const onidea = vi.fn();
        render(PhoneDock, { view: "artifacts", onview, onidea });

        screen.getByRole("navigation", { name: "Folium" });
        expect(screen.getByRole("button", { name: "Artifacts" })).toHaveAttribute(
            "aria-current",
            "page",
        );
        await userEvent.click(screen.getByRole("button", { name: "Files" }));
        await userEvent.click(screen.getByRole("button", { name: "Idea" }));

        expect(onview).toHaveBeenCalledWith("files");
        expect(onidea).toHaveBeenCalledOnce();
    });
});

describe("NoteText", () => {
    it("shows the folders of a note and has no tooltip on them", () => {
        const { container } = render(NoteText, { folder: "Garden / Beds", notebook: "Shed" });

        expect(container.querySelector(".folder")).toHaveTextContent("Shed / Garden / Beds");
        expect(container.querySelector("[title]")).toBeNull();
    });
});

describe("NotePanel", () => {
    const part = (text: string) => createRawSnippet(() => ({ render: () => `<p>${text}</p>` }));

    it("is a region with two tabs that the arrow keys change", async () => {
        const ontab = vi.fn();
        const props = { info: part("the facts"), relations: part("the graph"), ontab };
        const { rerender } = render(NotePanel, { ...props, tab: "info" });
        screen.getByRole("region", { name: "Note details" });
        screen.getByRole("tablist", { name: "Note details" });
        const info = screen.getByRole("tab", { name: "Info" });
        expect(info).toHaveAttribute("aria-selected", "true");
        expect(screen.getByRole("tabpanel", { name: "Info" })).toHaveTextContent("the facts");

        info.focus();
        await userEvent.keyboard("{ArrowRight}");
        expect(ontab).toHaveBeenLastCalledWith("relations");
        await rerender({ ...props, tab: "relations" });

        expect(screen.getByRole("tab", { name: "Relations" })).toHaveFocus();
        expect(screen.getByRole("tabpanel", { name: "Relations" })).toHaveTextContent("the graph");
        await userEvent.keyboard("{ArrowRight}");
        expect(ontab).toHaveBeenLastCalledWith("info");
    });

    it("has a close button only where it can be closed", () => {
        render(NotePanel, { tab: "info" });
        expect(screen.queryByRole("button", { name: "Close note details" })).toBeNull();
    });
});

describe("RelationsPanel", () => {
    it("has the headings of the page only when there is an outline", () => {
        render(RelationsPanel);

        screen.getByRole("region", { name: "Relations" });
        expect(screen.queryByText("On this page")).toBeNull();
    });

    it("shows the outline under its label", () => {
        const outline = createRawSnippet(() => ({ render: () => "<span>This week</span>" }));
        render(RelationsPanel, { outline });

        screen.getByText("On this page");
        screen.getByText("This week");
    });
});

describe("EditBar", () => {
    it("names each tool", async () => {
        const onbold = vi.fn();
        render(EditBar, { onbold });

        for (const name of ["Link", "List", "Check box", "Undo"]) {
            screen.getByRole("button", { name });
        }
        await userEvent.click(screen.getByRole("button", { name: "Bold" }));

        expect(onbold).toHaveBeenCalledOnce();
    });
});

describe("a pinned page tab", () => {
    it("offers to unpin instead of close", async () => {
        const user = userEvent.setup();
        const onunpin = vi.fn();
        render(PageTab, { label: "Tomato", selected: false, pinned: true, onunpin });

        await user.click(screen.getByRole("button", { name: "Unpin Tomato" }));

        expect(onunpin).toHaveBeenCalledOnce();
        expect(screen.queryByRole("button", { name: "Close Tomato" })).toBeNull();
    });
});
