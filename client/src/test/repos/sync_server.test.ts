import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const ADDRESS = "https://sync.example.org";

// The settings page of the app, with the sync server on it.
const settings = async (
    mobile = false,
    before: (api: FakeApi) => Promise<void> = async () => {},
) => {
    const world = new World(mobile);
    await before(world.api);
    const { container } = render(AppShell, { props: { services: world.services } });
    await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    await world.services.tabs.open({ kind: "repos", repoId: FakeApi.REPO_ID });
    await screen.findByText("Sync server (optional)");
    return { api: world.api, container };
};

const type = (name: string, value: string) =>
    fireEvent.input(screen.getByRole("textbox", { name }), { target: { value } });

const join = async (code: string) => {
    await screen.findByRole("textbox", { name: "Server address" });
    await type("Server address", ADDRESS);
    const field = (name: string) => screen.getByRole("textbox", { name });
    expect(field("Server address")).toHaveAttribute("inputmode", "url");
    expect(field("Invite code")).toHaveAttribute("autocapitalize", "none");
    await type("Invite code", code);
    await fireEvent.click(screen.getByRole("button", { name: "Join" }));
};

// Presses a button once the step before it is over.
const press = async (name: string) => {
    const button = await screen.findByRole("button", { name });
    await waitFor(() => expect(button).toBeEnabled());
    await fireEvent.click(button);
};

describe("the sync server", () => {
    beforeEach(() => World.clear());
    afterEach(() => vi.restoreAllMocks());

    const window_is = (state: DocumentVisibilityState) => {
        vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
        document.dispatchEvent(new Event("visibilitychange"));
    };
    const later = (ms: number) => new Promise((done) => setTimeout(done, ms));

    it("names the group and says once what it does", async () => {
        await settings();

        expect(screen.queryByText("Sync server", { exact: true })).toBeNull();
    });

    it("asks nothing while the window is hidden", async () => {
        const { api } = await settings();
        await join("GOOD-CODE-0001");
        await screen.findByText("Connected to sync.example.org");

        window_is("hidden");
        const asked = vi.spyOn(api, "relayState");
        await later(2300);
        expect(asked).not.toHaveBeenCalled();

        window_is("visible");
        await waitFor(() => expect(asked).toHaveBeenCalled());
    });

    it("says that all sync is off in place of the state of the connection", async () => {
        const { api } = await settings();
        await join("GOOD-CODE-0001");
        await screen.findByText("Connected to sync.example.org");

        await fireEvent.click(screen.getByRole("switch", { name: "Sync all notebooks" }));
        await screen.findByText("Sync of all notebooks is off");
        expect(screen.queryByText("Connected to sync.example.org")).toBeNull();

        // A fault of the connection that was is not told either.
        const reason = "Join again with a new code.";
        api.relayStatus = {
            state: { kind: "Failed", reason, join_again: true },
            repos_left_out: 0,
        };
        await later(1300);
        expect(screen.queryByText(reason)).toBeNull();
        expect(screen.queryByRole("textbox", { name: "Invite code" })).toBeNull();
        expect(screen.getByRole("button", { name: "Leave" })).toBeEnabled();
    });

    it("takes the message of a failed read away after a good one", async () => {
        const { api } = await settings();
        await join("GOOD-CODE-0001");
        await screen.findByText("Connected to sync.example.org");

        vi.spyOn(api, "relayState").mockRejectedValueOnce("the state was not read");

        await screen.findByText("the state was not read", {}, { timeout: 3000 });
        await waitFor(() => expect(screen.queryByText("the state was not read")).toBeNull(), {
            timeout: 3000,
        });
    });

    it("offers a new code only when only that helps, whatever the words are", async () => {
        const { api } = await settings();
        await join("GOOD-CODE-0001");
        await screen.findByText("Connected to sync.example.org");

        const reason = "Join again with a new code.";
        api.relayStatus = {
            state: { kind: "Failed", reason, join_again: false },
            repos_left_out: 0,
        };
        await screen.findByText(reason, {}, { timeout: 3000 });
        expect(screen.queryByRole("textbox", { name: "Invite code" })).toBeNull();

        api.relayStatus = {
            state: { kind: "Failed", reason: "Gone.", join_again: true },
            repos_left_out: 0,
        };
        await screen.findByRole("textbox", { name: "Invite code" }, { timeout: 3000 });
    });

    it("says what it does and joins with an address and a code, also on a phone", async () => {
        const { api } = await settings(true);
        screen.getByText(
            "Your other devices see a change in seconds, at most in about a minute. The server never gets your notes.",
        );

        await join("GOOD-CODE-0001");

        await screen.findByText("Connected to sync.example.org");
        expect((await api.getAppSettings()).relay_address).toBe(ADDRESS);
        expect(screen.queryByRole("textbox", { name: "Invite code" })).toBeNull();
    });

    it("says in plain words that a used or old code does not work", async () => {
        await settings();

        await join("OLD-CODE");

        await screen.findByText("This code does not work. It may be used already, or too old.");
        screen.getByRole("button", { name: "Join" });
    });

    it("shows a code for one more device", async () => {
        await settings();
        await join("GOOD-CODE-0001");

        await press("Add a device");

        await screen.findByText("NEXT-CODE-0002");
    });

    it("forgets the key on Leave and says when the server still knows the device", async () => {
        const { api } = await settings();
        api.relayReached = false;
        await join("GOOD-CODE-0001");

        await press("Leave");

        await screen.findByText(
            "This device left. The server could not be reached, so it still knows this device.",
        );
        expect(api.relayKey).toBeNull();
        screen.getByRole("textbox", { name: "Server address" });
    });

    it("never shows the key", async () => {
        const { container } = await settings();
        await join("GOOD-CODE-0001");
        await screen.findByRole("button", { name: "Add a device" });

        expect(container.innerHTML).not.toContain("made-up-key");
    });

    it("says how many repos are over the limit, and why there is no connection", async () => {
        const { api } = await settings(false, async (api) => {
            await api.joinRelay(ADDRESS, "GOOD-CODE-0001");
            api.relayStatus = { state: { kind: "Connected" }, repos_left_out: 3 };
        });
        await screen.findByText(
            "The server takes 100 notebooks. 3 more are checked on the usual schedule.",
        );

        const reason = "This device was removed from the server. Join again with a new code.";
        api.relayStatus = {
            state: { kind: "Failed", reason, join_again: true },
            repos_left_out: 0,
        };

        await screen.findByText(reason, {}, { timeout: 3000 });
        screen.getByRole("textbox", { name: "Invite code" });
    });
});
