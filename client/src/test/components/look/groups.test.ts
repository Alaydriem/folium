import { render, screen } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import ArtifactCard from "../../../components/look/groups/ArtifactCard.svelte";
import ArtifactEmbed from "../../../components/look/groups/ArtifactEmbed.svelte";
import AskCard from "../../../components/look/groups/AskCard.svelte";
import SettingLine from "../../../components/look/groups/SettingLine.svelte";
import PopMenu from "../../../components/look/groups/PopMenu.svelte";
import SearchResult from "../../../components/look/groups/SearchResult.svelte";
import MenuHost from "./MenuHost.svelte";

describe("ArtifactCard", () => {
    it("is one button named by the title and opens with it", async () => {
        const onclick = vi.fn();
        render(ArtifactCard, { title: "Rain chart", used: "Used in Water plan", onclick });

        await userEvent.click(screen.getByRole("button", { name: "Rain chart" }));

        expect(onclick).toHaveBeenCalledOnce();
    });
});

describe("ArtifactEmbed", () => {
    it("can reload and expand the artifact", async () => {
        const onreload = vi.fn();
        const onexpand = vi.fn();
        render(ArtifactEmbed, { title: "Rain chart", onreload, onexpand });

        await userEvent.click(screen.getByRole("button", { name: "Reload" }));
        await userEvent.click(screen.getByRole("button", { name: "Expand" }));

        expect(onreload).toHaveBeenCalledOnce();
        expect(onexpand).toHaveBeenCalledOnce();
    });
});

describe("SearchResult", () => {
    it("is an option that marks what was found", () => {
        render(SearchResult, {
            title: "Rain barrel",
            place: "Tools",
            selected: true,
            parts: [
                { text: "Holds ", found: false },
                { text: "rain", found: true },
            ],
        });
        const option = screen.getByRole("option", { name: /Rain barrel/ });

        expect(option).toHaveAttribute("aria-selected", "true");
        expect(option.querySelector("mark")).toHaveTextContent("rain");
    });
});

describe("PopMenu", () => {
    it("is a menu whose items the arrow keys walk, and Escape closes it", async () => {
        const onclose = vi.fn();
        render(MenuHost, { onclose });
        screen.getByRole("menu", { name: "Water plan" });

        expect(screen.getByRole("menuitem", { name: "Pin" })).toHaveFocus();
        await userEvent.keyboard("{ArrowDown}");
        expect(screen.getByRole("menuitem", { name: "Rename" })).toHaveFocus();
        await userEvent.keyboard("{Escape}");

        expect(onclose).toHaveBeenCalledOnce();
    });

    it("leaves the keys to its holder without a way to close", () => {
        render(PopMenu, { label: "Water plan" });

        expect(screen.getByRole("menu", { name: "Water plan" })).toBeInTheDocument();
    });
});

describe("AskCard", () => {
    it("is an alert dialog with its text, and Escape says no", async () => {
        const onclose = vi.fn();
        render(AskCard, {
            title: "Delete Winter squash?",
            text: "You can bring it back.",
            role: "alertdialog",
            onclose,
        });
        const dialog = screen.getByRole("alertdialog", { name: "Delete Winter squash?" });

        expect(dialog).toHaveAccessibleDescription("You can bring it back.");
        expect(dialog).toHaveAttribute("aria-modal", "true");
        await userEvent.keyboard("{Escape}");

        expect(onclose).toHaveBeenCalledOnce();
    });
});

describe("SettingLine", () => {
    it("gives its holder the ids that name and describe the control", () => {
        const { container } = render(SettingLine, {
            id: "sync",
            title: "Sync",
            text: "Says more.",
        });

        expect(container.querySelector("#sync-title")).toHaveTextContent("Sync");
        expect(container.querySelector("#sync-text")).toHaveTextContent("Says more.");
    });
});
