import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it } from "vitest";
import { get } from "svelte/store";
import AppShell from "../../components/shell/AppShell.svelte";
import { AppStore } from "../../js/app/services/AppStore";
import { LostText } from "../../js/app/LostText";
import { FakeApi } from "../fake_api";
import { World } from "./world";

const REPO = FakeApi.REPO_ID;
const TOLD = "Folium stays open in the background";

describe("closing the window", () => {
    let world: World;
    // What happened, in the order in which it happened.
    let order: string[];

    const show = async () => {
        const view = render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        return view;
    };
    const unsaved = (save: () => Promise<void> = async () => void order.push("flush")) =>
        world.services.flushes.register(
            () => ({ tabId: "x", repoId: REPO, path: "Plan.md" }),
            save,
        );
    const failing = () =>
        unsaved(() => {
            order.push("flush");
            return Promise.reject(new Error("disk full"));
        });
    const press = async (name: string) =>
        fireEvent.click(await screen.findByRole("button", { name }));

    beforeEach(async () => {
        await World.clear();
        world = new World();
        order = [];
        world.api.changeOnDisk(REPO, "Plan.md", "first words");
        world.api.trayIcon = true;
        world.api.windowCalls = order;
        world.window.calls = order;
    });

    it.each([
        [false, "next to the clock"],
        [true, "in the menu bar"],
    ])("says where the icon is, with mac = %s", async (mac, place) => {
        world = new World(false, mac);
        world.api.trayIcon = true;
        await show();
        const closed = world.window.close();
        expect(
            await screen.findByText(
                "It keeps syncing your notes. To open or quit it, use its icon " +
                    `${place}. You can change this in the settings.`,
            ),
        ).toBeInTheDocument();
        await press("Keep it open");
        await closed;
    });

    it("saves the notes and the tabs, says so the first time, and then hides", async () => {
        await show();
        await world.services.tabs.open(world.note("Plan.md"));
        unsaved();
        const closed = world.window.close();
        expect(await screen.findByText(TOLD)).toBeInTheDocument();
        expect(order).not.toContain("hide");
        await press("Close the window");
        await closed;
        expect(order).toEqual(["close", "flush", "show", "hide"]);
        const kept = await (await AppStore.load()).get<{ tabs: unknown[] }>("tabs");
        expect(kept?.tabs).toHaveLength(1);
    });

    it("says it only the first time", async () => {
        await show();
        const first = world.window.close();
        await press("Close the window");
        await first;
        order.length = 0;
        await world.window.close();
        expect(order).toEqual(["close", "hide"]);
        expect(screen.queryByText(TOLD)).toBeNull();
    });

    it("stays open, and says it again, when the person keeps it open", async () => {
        await show();
        const first = world.window.close();
        await press("Keep it open");
        await first;
        expect(order).not.toContain("hide");
        const second = world.window.close();
        expect(await screen.findByText(TOLD)).toBeInTheDocument();
        await press("Keep it open");
        await second;
    });

    it("ends as before when the setting is off", async () => {
        const settings = await world.api.getAppSettings();
        await world.api.setAppSettings({ ...settings, keep_running: false });
        await show();
        unsaved();
        await world.window.close();
        expect(order).toEqual(["close", "flush", "destroy"]);
    });

    it("ends as before when there is no icon by the clock", async () => {
        world.api.trayIcon = false;
        await show();
        await world.window.close();
        expect(order).toEqual(["close", "destroy"]);
    });

    it("asks, with the window shown, before it hides over a change that was not saved", async () => {
        await show();
        failing();
        const kept = world.window.close();
        expect(await screen.findByText("Close without saving?")).toBeInTheDocument();
        expect(order).toEqual(["close", "flush", "show"]);
        expect(screen.getByText(/It is lost if Folium ends or you sign out/)).toBeInTheDocument();
        await press("Keep it open");
        await kept;
        expect(order).not.toContain("hide");
        expect(order).not.toContain("destroy");

        const closed = world.window.close();
        await press("Close");
        await press("Close the window");
        await closed;
        expect(order).toContain("hide");
    });

    it("does one close for two quick ones", async () => {
        await show();
        unsaved();
        const first = world.window.close();
        const second = world.window.close();
        await press("Close the window");
        await Promise.all([first, second]);
        expect(order.filter((step) => step === "flush")).toHaveLength(1);
        expect(order.filter((step) => step === "hide")).toHaveLength(1);
    });

    it("hides too when the close comes before the page is ready", async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(world.window.listens).toBe(true));
        expect(get(world.services.repos.ready)).toBe(false);
        const closed = world.window.close();
        await press("Close the window");
        await closed;
        expect(order).toContain("hide");
        expect(order).not.toContain("destroy");
    });

    it("saves, then ends Folium on Quit", async () => {
        await show();
        unsaved();
        world.api.events.emitQuitRequested(1);
        await waitFor(() => expect(order).toContain("quit"));
        expect(order).toEqual(["flush", "quit"]);
    });

    it("shows the window and asks before Quit loses a change", async () => {
        await show();
        failing();
        world.api.events.emitQuitRequested(1);
        expect(await screen.findByText("Close without saving?")).toBeInTheDocument();
        expect(order).toEqual(["flush", "show"]);
        await press("Keep it open");
        expect(order).not.toContain("quit");

        world.api.events.emitQuitRequested(1);
        await press("Close");
        await waitFor(() => expect(order).toContain("quit"));
    });

    it("saves and then ends on Quit while the message of the first close is open", async () => {
        await show();
        const closing = world.window.close();
        expect(await screen.findByText(TOLD)).toBeInTheDocument();
        world.api.events.emitQuitRequested(1);
        await waitFor(() => expect(order).toContain("quit"));
        await press("Keep it open");
        await closing;
        expect(order).not.toContain("hide");
    });

    it("saves and then answers when the computer is about to end the session", async () => {
        await show();
        unsaved();
        world.api.events.emitSaveRequested(4);
        await waitFor(() => expect(order).toEqual(["flush", "saved 4"]));
    });

    it("answers also when a change cannot be saved, so that nothing waits for it", async () => {
        await show();
        failing();
        world.api.events.emitSaveRequested(2);
        await waitFor(() => expect(order).toEqual(["flush", "saved 2"]));
        expect(screen.queryByText("Close without saving?")).toBeNull();
    });

    it("answers each Quit at once, also while its question is open", async () => {
        await show();
        failing();
        world.api.events.emitQuitRequested(1);
        await screen.findByText("Close without saving?");
        world.api.events.emitQuitRequested(2);
        await waitFor(() => expect(world.api.quitsTaken).toEqual([1, 2]));
        await press("Keep it open");
    });

    it("tells of another Folium that was started, and quits on Quit Folium", async () => {
        await show();
        unsaved();
        world.api.events.emitAnotherStarted("Folium-8.exe");
        expect(
            await screen.findByText("Another Folium was started: Folium-8.exe."),
        ).toBeInTheDocument();
        expect(screen.getByText("Quit this one first, then start it again.")).toBeInTheDocument();
        await press("Quit Folium");
        await waitFor(() => expect(order).toContain("quit"));
    });

    it("goes on when the person keeps this one", async () => {
        await show();
        world.api.events.emitAnotherStarted("Folium-8.exe");
        await press("Keep this one");
        expect(order).not.toContain("quit");
    });

    // The question holds the only copy of the text, so no other question may answer it.
    it("does not quit over a text that is only in a question", async () => {
        await show();
        const lost = new LostText(
            world.services.flushes,
            world.services.overlays.confirm,
            async () => void order.push("show"),
            () => false,
        );
        const offered = lost.offer(REPO, "Plan.md", "Plan", "typed words");
        expect(await screen.findByText("Plan was not saved")).toBeInTheDocument();
        world.api.events.emitQuitRequested(1);
        world.api.events.emitAnotherStarted("Folium-8.exe");
        await waitFor(() => expect(order).toContain("show"));
        expect(screen.getByText("Plan was not saved")).toBeInTheDocument();
        expect(order).not.toContain("quit");
        await press("Leave it");
        await offered;
        await waitFor(() => expect(order).toContain("quit"));
    });

    it("tells Rust that the page takes Quit", async () => {
        await show();
        await waitFor(() => expect(world.api.pageListens).toBe(true));
    });
});

describe("the settings of this computer", () => {
    beforeEach(() => World.clear());

    const settings = async (mobile: boolean) => {
        const world = new World(mobile);
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.tabs.open({ kind: "repos", repoId: REPO });
        await screen.findByRole("switch", { name: "Show Markdown marks at the cursor" });
        return world;
    };
    const keeping = "Keep Folium by the clock";
    const starting = "Start with Windows";

    it("keeps both choices", async () => {
        const world = await settings(false);
        const keep = screen.getByRole("switch", { name: keeping });
        const start = screen.getByRole("switch", { name: starting });
        await waitFor(() => expect(keep).toHaveAttribute("aria-checked", "true"));
        expect(start).toHaveAttribute("aria-checked", "false");
        await fireEvent.click(keep);
        await fireEvent.click(start);
        await waitFor(async () => {
            const kept = await world.api.getAppSettings();
            expect([kept.keep_running, kept.start_with_system]).toEqual([false, true]);
        });
    });

    it("has none of them on a phone", async () => {
        await settings(true);
        expect(screen.queryByRole("switch", { name: keeping })).toBeNull();
        expect(screen.queryByRole("switch", { name: starting })).toBeNull();
    });
});
