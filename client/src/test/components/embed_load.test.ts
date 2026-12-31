import { render, screen } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EmbedCard from "../../components/editor/EmbedCard.svelte";
import type { LoadedPages } from "../../js/app/outside/LoadedPages";
import { PageLoads } from "../../js/app/outside/PageLoads";
import { TabManager } from "../../js/app/TabManager";
import { FlushRegistry } from "../../components/shell/FlushRegistry";
import { TabState } from "../../components/shell/TabState";
import { invokeCalls, mockInvoke } from "../tauri";

const OUTSIDE = "outside:logger";
const PATH = "art/rain.html";

describe("the card of a page in a note", () => {
    let ask = true;
    const frame = () => document.querySelector("iframe");
    const card = (props: { repoId?: string; pages?: LoadedPages; onexpand?: () => void }) =>
        render(EmbedCard, {
            props: {
                repoId: OUTSIDE,
                path: PATH,
                height: 400,
                onheight: () => {},
                ...props,
            },
        });
    const load = () => screen.findByRole("button", { name: "Load" });
    const kept = (): LoadedPages => {
        const paths = new Set<string>();
        return { has: (path) => paths.has(path), add: (path) => void paths.add(path) };
    };

    beforeEach(() => {
        ask = true;
        mockInvoke({
            artifact_access: () => ({ url: "about:blank", external: false, restart: false, ask }),
            artifact_storage_all: () => ({}),
        });
    });

    it("shows the name and Load, and makes no frame before the click", async () => {
        card({ pages: kept() });

        await load();

        expect(screen.getAllByText(/rain/).length).toBeGreaterThan(0);
        expect(frame()).toBeNull();
        expect(invokeCalls().map((call) => call.cmd)).not.toContain("artifact_preview");
        // It would lie over the button and take the click.
        expect(screen.queryByRole("button", { name: "Select page" })).toBeNull();

        await userEvent.click(screen.getByRole("button", { name: "Load" }));

        expect(frame()?.getAttribute("src")).toBe("about:blank");
        expect(screen.getByRole("button", { name: "Select page" })).toBeInTheDocument();
    });

    it("loads at once where nothing is asked", async () => {
        ask = false;
        card({});

        expect(await screen.findByTitle("rain.html")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Load" })).toBeNull();
    });

    it("stays loaded after Reload and when the card is made again", async () => {
        const pages = kept();
        const first = card({ pages });
        await userEvent.click(await load());

        await userEvent.click(screen.getByRole("button", { name: "Reload" }));
        expect(await screen.findByTitle("rain.html")).toBeInTheDocument();

        first.unmount();
        card({ pages });
        expect(await screen.findByTitle("rain.html")).toBeInTheDocument();
    });

    it("has no button for a tab of its own without a way to open one", async () => {
        card({});
        await load();

        expect(screen.queryByRole("button", { name: "Expand" })).toBeNull();
    });

    it("looks as before in a note of a notebook", async () => {
        ask = false;
        card({ repoId: "sample", onexpand: vi.fn() });

        expect(await screen.findByTitle("rain.html")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Expand" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Select page" })).toBeInTheDocument();
    });

    it("forgets what a tab loaded when the tab closes", async () => {
        const tabs = new TabManager(new FlushRegistry(), () => {});
        const target = { kind: "note" as const, repoId: OUTSIDE, path: "a.md" };
        await tabs.open(target, { newTab: true });
        const id = tabs.activeTab()!.id;
        const pages = PageLoads.of(tabs).forTab(id, OUTSIDE);
        pages.add(PATH);

        expect(PageLoads.of(tabs).forTab(id, OUTSIDE).has(PATH)).toBe(true);
        await tabs.open({ ...target, path: "b.md" }, { newTab: true });
        expect(pages.has(PATH)).toBe(true);
        expect(PageLoads.of(tabs).forTab(tabs.activeTab()!.id, OUTSIDE).has(PATH)).toBe(false);

        await tabs.close(id);

        expect(pages.has(PATH)).toBe(false);
        expect(TabState.target(tabs.activeTab())?.path).toBe("b.md");
    });
});
