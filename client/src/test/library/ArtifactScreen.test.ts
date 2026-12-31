import { render, screen } from "@testing-library/svelte";
import { get } from "svelte/store";
import { describe, expect, it, vi } from "vitest";
import { mockInvoke } from "../tauri";
import { World } from "../shell/world";
import { PhoneShell } from "../../components/phone/PhoneShell";
import { TabState } from "../../components/shell/TabState";
import { Menu } from "../../js/app/overlay/Menu";
import Harness from "./Harness.svelte";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "windows" }));

function open(active: boolean, onPhone = false, access = { external: false, restart: false }) {
    const world = new World();
    const phone = onPhone ? new PhoneShell(world.services) : undefined;
    vi.spyOn(world.api, "noteLinks").mockResolvedValue({
        outgoing: [],
        incoming: [
            {
                from_path: "Garden.md",
                to_path: "art/page.html",
                raw: "![[page.html]]",
                start: 0,
                end: 14,
                sentence: "",
                choices: [],
            },
        ],
    });
    mockInvoke({
        artifact_access: () => ({ url: "about:blank", ...access }),
        artifact_storage_all: () => ({}),
    });
    const props = { services: world.services, path: "art/page.html", active, phone };
    return { world, props, phone, shown: render(Harness, { props }) };
}

function change(world: World): void {
    world.api.events.emitRepoChanged({
        repo_id: "sample",
        paths: ["art/page.html"],
        source: "Outside",
    });
}

describe("artifact tab", () => {
    it("names the page and the notes that link to it", async () => {
        open(true);
        expect(await screen.findByRole("heading", { name: "page" })).toBeInTheDocument();
        expect(await screen.findByRole("button", { name: "Linked from 1 note" })).toBeVisible();
    });

    it("says that there is no internet access while the window keeps the page from it", async () => {
        open(true);

        expect(await screen.findByText("No internet access")).toBeInTheDocument();
    });

    // A narrow bar shows only the signs, so their words stay as tooltips.
    it("keeps the words of its signs as tooltips", async () => {
        open(true);

        expect(await screen.findByTitle("No internet access")).toHaveTextContent(
            "No internet access",
        );
        expect(await screen.findByTitle("Linked from 1 note")).toHaveAccessibleName(
            "Linked from 1 note",
        );
    });

    it.each([
        ["the setting is on", { external: true, restart: false }],
        ["the window waits for a restart to open", { external: true, restart: true }],
        ["the window waits for a restart to close", { external: false, restart: true }],
    ])("does not say it while %s", async (_, access) => {
        open(true, false, access);
        await screen.findByTitle("page.html");

        expect(screen.queryByText("No internet access")).toBeNull();
    });

    it("leaves the full screen when a phone goes back", async () => {
        const { phone } = open(true, true);
        (await screen.findByRole("button", { name: "Full screen" })).click();
        expect(await screen.findByRole("button", { name: "Exit full screen" })).toBeVisible();

        expect(await phone!.back()).toBe(true);

        await vi.waitFor(() =>
            expect(screen.queryByRole("button", { name: "Exit full screen" })).toBeNull(),
        );
        expect(await phone!.back()).toBe(false);
    });

    it("opens a hidden page again only when it shows, after the setting changes", async () => {
        const { props, shown } = open(true);
        const first = await screen.findByTitle("page.html");

        await shown.rerender({ ...props, active: false });
        document.body.dispatchEvent(new CustomEvent("folium:external-content", { bubbles: true }));
        await new Promise((done) => setTimeout(done, 0));
        expect(screen.queryByTitle("page.html")).toBeNull();

        await shown.rerender({ ...props, active: true });
        expect(await screen.findByTitle("page.html")).not.toBe(first);
    });

    it("keeps the frame of a tab in the background until it is shown again", async () => {
        const { world, props, shown } = open(true);
        const first = await screen.findByTitle("page.html");

        await shown.rerender({ ...props, active: false });
        expect(screen.getByTitle("page.html")).toBe(first);
        change(world);
        await new Promise((done) => setTimeout(done, 0));
        expect(screen.getByTitle("page.html")).toBe(first);

        await shown.rerender({ ...props, active: true });
        await vi.waitFor(() => expect(screen.getByTitle("page.html")).not.toBe(first));
    });

    it("has Edit code first in its menu and no Open, as the page is open", async () => {
        const { world } = open(true);
        await screen.findByTitle("page.html");

        (await screen.findByRole("button", { name: "More for page" })).click();

        const lines = get(world.services.overlays.store.menu)!.entries.filter(Menu.isItem);
        expect(lines.map((one) => one.label)).not.toContain("Open");
        expect(lines[0].label).toBe("Edit code");
        lines[0].pick!(lines[0]);
        await vi.waitFor(() =>
            expect(TabState.target(world.services.tabs.activeTab())).toMatchObject({
                kind: "code",
                path: "art/page.html",
            }),
        );
    });
});
