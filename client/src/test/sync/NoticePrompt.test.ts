import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;
const TITLE = "Show a notification when sync fails?";

describe("the notifications of a phone", () => {
    let world: World;

    beforeEach(async () => {
        await World.clear();
        world = new World(true);
    });

    const show = async () => {
        const view = render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        // The question comes some steps after the list.
        await new Promise((done) => setTimeout(done, 50));
        return view;
    };
    const syncOn = () => world.services.repos.change(REPO, { sync_on: true });
    // A notebook with an address, whose switch is off.
    const addressed = async () => {
        await world.api.setRepoAddress(REPO, "https://git.example.com/you/garden.git");
        const [repo] = await world.api.listRepos();
        await world.api.updateRepo(REPO, repo.name, { ...repo.settings, sync_on: false });
    };
    // As a list that already says so when Folium starts.
    const syncWasOn = async () => {
        await addressed();
        const [repo] = await world.api.listRepos();
        await world.api.updateRepo(REPO, repo.name, { ...repo.settings, sync_on: true });
    };
    const question = () => screen.queryByText(TITLE);
    const press = async (name: string) =>
        fireEvent.click(await screen.findByRole("button", { name }));
    const target = () => TabState.target(world.services.tabs.activeTab());

    it("asks when sync goes on, and then asks the system", async () => {
        await addressed();
        await show();
        expect(question()).toBeNull();

        await syncOn();
        expect(await screen.findByText(TITLE)).toBeVisible();
        expect(
            screen.getByText("Folium tells you when changes are only on this phone."),
        ).toBeVisible();
        await press("Allow");

        await waitFor(() => expect(world.api.noticesAsked).toBe(1));
    });

    it("asks at the start when sync is on already, and never again after Not now", async () => {
        await syncWasOn();
        const view = await show();
        await press("Not now");
        await waitFor(() => expect(question()).toBeNull());
        view.unmount();

        await show();
        await syncOn();
        await new Promise((done) => setTimeout(done, 50));

        expect(question()).toBeNull();
        expect(world.api.noticesAsked).toBe(0);
    });

    it("does not ask for a notebook with no address, though its switch is on", async () => {
        await world.api.addRepo({ kind: "New", root: "C:/samples/Attic" });
        await show();

        expect(question()).toBeNull();
    });

    it("never asks on a computer", async () => {
        world = new World(false);
        await syncWasOn();
        await show();
        expect(question()).toBeNull();
    });

    it("opens the sync page of the notice that started Folium", async () => {
        world.api.tapNotice(REPO);
        await show();
        await waitFor(() => expect(target()).toEqual({ kind: "sync", repoId: REPO }));
    });

    it("opens on a computer the sync page that the icon by the clock asks for", async () => {
        world = new World(false);
        await show();
        world.api.tapNotice(REPO);
        await waitFor(() => expect(target()).toEqual({ kind: "sync", repoId: REPO }));
    });

    it("opens the sync page of a notice while Folium runs", async () => {
        await show();
        expect(target()?.kind).not.toBe("sync");
        world.api.tapNotice(REPO);
        await waitFor(() => expect(target()).toEqual({ kind: "sync", repoId: REPO }));
    });
});

describe("the question about notices and the setup of sync", () => {
    const ADDRESS = "https://git.example.com/you/attic.git";
    let world: World;
    let garden: string;

    beforeEach(async () => {
        await World.clear();
        world = new World(true);
        garden = (await world.api.addRepo({ kind: "New", root: "C:/samples/Attic" })).id;
    });

    afterEach(() => {
        delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    });

    const settle = () => new Promise((done) => setTimeout(done, 100));
    const question = () => screen.queryByText(TITLE);
    const setUp = async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.setUpSync(garden);
        await screen.findByRole("textbox", { name: "Address" });
        await world.services.repos.setups.start(garden, ADDRESS, "made-up-token");
    };

    it("does not ask over the page of the setup, and asks after it is left", async () => {
        world.api.setupOutcome = { kind: "SendsLater" };
        await setUp();
        await settle();
        expect(question()).toBeNull();

        await world.services.tabs.reveal({ kind: "repos", repoId: "" });

        expect(await screen.findByText(TITLE)).toBeVisible();
    });

    it("asks on a narrow phone once the page went to the files", async () => {
        // The window is as wide as a phone.
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get: () => 390,
        });

        await setUp();

        expect(await screen.findByText(TITLE)).toBeVisible();
    });
});
