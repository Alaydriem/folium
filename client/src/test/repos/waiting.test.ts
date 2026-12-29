import { debug, error, info, warn } from "@charlesportwoodii/tauri-plugin-curia";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import { AppStore } from "../../js/app/services/AppStore";
import type { AddRepo, Repo, WaitingRepo } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

// The back gesture of Android, as the window would hand it to the page.
const android = vi.hoisted(() => ({ back: null as null | (() => void) }));
vi.mock("@tauri-apps/api/app", async (original) => ({
    ...(await original<object>()),
    onBackButtonPress: async (back: () => void) => {
        android.back = back;
        return { unregister: async () => void (android.back = null) };
    },
}));

const GARDEN: WaitingRepo = {
    id: "garden",
    name: "Garden journal",
    address: "https://github.com/willow/garden-journal.git",
    color: "Green",
    dye: null,
    icon: null,
};
const BEANS: WaitingRepo = {
    id: "beans",
    name: "Bean rows",
    address: "https://github.com/willow/bean-rows.git",
    color: "Orange",
    dye: null,
    icon: null,
};
const TOKEN = "made-up-token-1234";

const logged = () =>
    JSON.stringify([debug, error, info, warn].map((log) => vi.mocked(log).mock.calls));

// A new phone: no repo, two that wait, and the name of git from the backup.
const phone = async (options: { repos?: boolean; waiting?: WaitingRepo[]; ask?: boolean } = {}) => {
    android.back = null;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
    const world = new World(true);
    const api = world.api;
    await api.setAppSettings({
        ...(await api.getAppSettings()),
        author_name: "Sample Person",
        author_email: "sample@example.invalid",
    });
    if (!options.repos) await api.removeRepo(FakeApi.REPO_ID);
    // The one question about notifications is answered, unless a test is about it.
    await (await AppStore.load()).set("notices_asked", !options.ask);
    api.waitingRepos.push(...(options.waiting ?? [GARDEN, BEANS]));
    const view = render(AppShell, { props: { services: world.services } });
    const { container } = view;
    await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    // The screen comes once the page knows that the name of git is there.
    if (!options.repos) await screen.findByRole("heading", { name: "Your notebooks" });
    return { world, api, container, view };
};

// Downloads that stay open until the test ends each of them.
const held = (api: FakeApi) => {
    const real = api.addRepo.bind(api);
    const requests: AddRepo[] = [];
    const ends: { succeed: () => void; fail: (reason: string) => void }[] = [];
    vi.spyOn(api, "addRepo").mockImplementation((request) => {
        requests.push(request);
        return new Promise<Repo>((resolve, reject) => {
            const succeed = () => void real(request).then(resolve, reject);
            ends.push({ succeed, fail: reject });
        });
    });
    return {
        requests,
        succeed: (at = 0) => ends[at].succeed(),
        fail: (reason: string, at = 0) => ends[at].fail(reason),
    };
};

const clone = (request: AddRepo) => {
    if (request.kind !== "Clone") throw new Error("not a clone");
    return request;
};

const row = (name: string) => screen.getByRole("listitem", { name });
const press = (inside: HTMLElement, name: string) =>
    fireEvent.click(within(inside).getByRole("button", { name }));
const token = (name: string) => within(row(name)).getByLabelText("Access token");

const start = async (name: string, typed = "") => {
    await press(row(name), "Download");
    if (typed) await fireEvent.input(token(name), { target: { value: typed } });
    await press(row(name), "Download");
};

describe("the repos of the backup", () => {
    beforeEach(() => World.clear());
    afterEach(() => vi.restoreAllMocks());

    it("stand in the place of the first start", async () => {
        await phone();

        screen.getByRole("heading", { name: "Your notebooks" });
        screen.getByText(
            "From your settings backup. Download the notebooks that you want on this phone.",
        );
        screen.getByText("Your notes and your tokens are not in the backup.");
        expect(within(row("Garden journal")).getByText("Not on this phone yet")).toBeVisible();
        within(row("Bean rows")).getByRole("button", { name: "Download" });
        expect(screen.queryByText("Start your notebook")).toBeNull();
        expect(screen.queryByRole("button", { name: "Remove from the list" })).toBeNull();
        expect(screen.queryByLabelText("Access token")).toBeNull();
    });

    it("show the address, the token field and the removal after a tap on Download", async () => {
        const { api } = await phone();
        const add = vi.spyOn(api, "addRepo");

        await press(row("Bean rows"), "Download");

        within(row("Bean rows")).getByText("github.com/willow/bean-rows");
        expect(token("Bean rows")).toHaveAttribute("type", "password");
        within(row("Bean rows")).getByRole("button", { name: "Remove from the list" });
        expect(add).not.toHaveBeenCalled();
    });

    it("download with their own id, and show the progress in the row only", async () => {
        const { api, world } = await phone();
        const download = held(api);

        await start("Garden journal", TOKEN);

        const request = clone(download.requests[0]);
        expect(request).toMatchObject({
            url: GARDEN.address,
            root: null,
            token: TOKEN,
            waiting: "garden",
        });
        api.events.emitCloneProgress({
            clone_id: request.clone_id,
            name: "Garden journal",
            phase: "Receiving",
            done: 3720,
            total: 9800,
            bytes: 0,
        });
        await screen.findByText("Receiving, 3,720 of 9,800");
        expect(screen.getAllByText("Garden journal")).toHaveLength(1);
        expect(JSON.stringify(get(world.services.repos.clones.jobs))).not.toContain(TOKEN);
    });

    it("keep the token out of the field, the job and the log", async () => {
        const { api, world } = await phone();
        const download = held(api);
        const jobs = () => JSON.stringify(get(world.services.repos.clones.jobs));

        await start("Bean rows", TOKEN);
        expect(jobs()).not.toContain(TOKEN);
        download.fail("The server did not accept the token.");
        await screen.findByText("The server did not accept the token.");

        expect(token("Bean rows")).toHaveValue("");
        expect(jobs()).not.toContain(TOKEN);
        expect(logged()).not.toContain(TOKEN);
    });

    it("keep a row with its reason when the download fails, also after Try again", async () => {
        const { api } = await phone();
        const download = held(api);

        await start("Bean rows");
        download.fail("The server did not answer.");

        await screen.findByText("The server did not answer.");
        expect(token("Bean rows")).toBeVisible();
        within(row("Bean rows")).getByRole("button", { name: "Remove from the list" });
        await press(row("Bean rows"), "Download");
        expect(download.requests).toHaveLength(2);
        expect(clone(download.requests[1]).waiting).toBe("beans");
    });

    it("open the steps of a download, and a cancel there brings the row back", async () => {
        const { api } = await phone();
        const download = held(api);
        vi.spyOn(api, "cancelClone").mockImplementation(async () => download.fail("canceled"));
        await start("Garden journal");

        await fireEvent.click(within(row("Garden journal")).getByRole("button"));
        await screen.findByText("Cloning");
        await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

        await waitFor(() => within(row("Garden journal")).getByText("Not on this phone yet"));
        expect(screen.queryByText("Cloning")).toBeNull();
        expect(screen.queryByText("canceled")).toBeNull();
    });

    it("keep the reason when a download fails while its steps show", async () => {
        const { api } = await phone();
        const download = held(api);
        await start("Garden journal");
        await fireEvent.click(within(row("Garden journal")).getByRole("button"));
        await screen.findByText("Cloning");

        download.fail("The server did not answer.");

        await waitFor(() => expect(screen.queryByText("Cloning")).toBeNull());
        within(row("Garden journal")).getByText("The server did not answer.");
    });

    it("stay open after a download, with a finished row, until Open Folium", async () => {
        const { api } = await phone();
        expect(screen.queryByRole("button", { name: "Open Folium" })).toBeNull();

        await start("Garden journal");

        await within(row("Garden journal")).findByText("On this phone");
        screen.getByRole("heading", { name: "Your notebooks" });
        expect(within(row("Garden journal")).queryByRole("button")).toBeNull();
        expect(screen.queryByRole("button", { name: "Set up another notebook" })).toBeNull();
        expect(document.querySelector("[data-bar]")).toBeNull();
        expect(api.waitingRepos).toHaveLength(1);

        await start("Bean rows");
        await within(row("Bean rows")).findByText("On this phone");
        screen.getByRole("heading", { name: "Your notebooks" });

        await fireEvent.click(screen.getByRole("button", { name: "Open Folium" }));
        await waitFor(() =>
            expect(screen.queryByRole("heading", { name: "Your notebooks" })).toBeNull(),
        );
    });

    it("hold the question about notifications until the screen is closed", async () => {
        await phone({ ask: true });
        const question = () => screen.queryByText("Show a notification when sync fails?");

        await start("Garden journal");
        await within(row("Garden journal")).findByText("On this phone");
        // The question would come some steps after the list.
        await new Promise((done) => setTimeout(done, 50));
        expect(question()).toBeNull();

        await fireEvent.click(screen.getByRole("button", { name: "Open Folium" }));

        expect(await screen.findByText("Show a notification when sync fails?")).toBeVisible();
    });

    const heading = () => screen.queryByRole("heading", { name: "Your notebooks" });
    const downloaded = async () => {
        await start("Garden journal");
        await within(row("Garden journal")).findByText("On this phone");
    };

    it("close for the sync page of a tapped notification, and the download goes on", async () => {
        const { api, world } = await phone();
        const download = held(api);
        await start("Garden journal");
        await start("Bean rows");
        download.succeed(0);
        await within(row("Garden journal")).findByText("On this phone");

        api.tapNotice("garden");

        await waitFor(() => expect(heading()).toBeNull());
        expect(TabState.target(world.services.tabs.activeTab())?.kind).toBe("sync");
        expect(get(world.services.repos.clones.jobs)).toContainEqual(
            expect.objectContaining({ waiting: "beans", failure: "" }),
        );
        download.succeed(1);
        await waitFor(() => expect(get(world.services.repos.repos)).toHaveLength(2));
        expect(heading()).toBeNull();
    });

    it("close when a tab is chosen, and not for a tab that the start restores", async () => {
        const { world, view } = await phone();
        await downloaded();
        const tabs = world.services.tabs;
        await tabs.open({ kind: "repos", repoId: "" });
        await waitFor(() => expect(heading()).toBeNull());
        world.services.repos.waiting.open();
        await screen.findByRole("heading", { name: "Your notebooks" });

        view.unmount();
        render(AppShell, { props: { services: world.services } });
        await screen.findByRole("heading", { name: "Your notebooks" });
        await tabs.saved();
        await new Promise((done) => setTimeout(done, 50));
        screen.getByRole("heading", { name: "Your notebooks" });

        await tabs.select(tabs.activeTab()!.id);
        await waitFor(() => expect(heading()).toBeNull());
    });

    it("stay for a tab while no repo is on the phone", async () => {
        const { world } = await phone();

        await world.services.tabs.open({ kind: "repos", repoId: "" });

        screen.getByRole("heading", { name: "Your notebooks" });
    });

    it("say for long enough, with a button, that a removal failed", async () => {
        const { api } = await phone();
        vi.spyOn(api, "removeWaitingRepo").mockRejectedValue("The list could not be saved.");
        await press(row("Bean rows"), "Download");
        await press(row("Bean rows"), "Remove from the list");
        await press(await screen.findByRole("alertdialog"), "Remove");

        const said = await screen.findByText("The list could not be saved.");

        within(said).getByRole("button", { name: "OK" });
    });

    it("leave the rest in Settings under Repos", async () => {
        const { world } = await phone();
        await start("Garden journal");
        await within(row("Garden journal")).findByText("On this phone");

        await fireEvent.click(screen.getByRole("button", { name: "Open Folium" }));
        await world.services.tabs.open({ kind: "repos", repoId: "garden" });

        await screen.findByText("Sync server (optional)");
        expect(screen.queryByRole("heading", { name: "Your notebooks" })).toBeNull();
        within(row("Bean rows")).getByText("Not on this phone yet");
        // Above all settings of the device.
        expect(
            row("Bean rows").compareDocumentPosition(
                screen.getByRole("group", { name: "This device" }),
            ),
        ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(screen.queryByRole("listitem", { name: "Garden journal" })).toBeNull();
    });

    it("keep the screen when one of two downloads ends and the other fails", async () => {
        const { api } = await phone();
        const download = held(api);
        await start("Garden journal");
        await start("Bean rows");

        download.succeed(0);
        await within(row("Garden journal")).findByText("On this phone");
        download.fail("The server did not answer.", 1);

        await within(row("Bean rows")).findByText("The server did not answer.");
        within(row("Garden journal")).getByText("On this phone");
        screen.getByRole("heading", { name: "Your notebooks" });
        screen.getByRole("button", { name: "Open Folium" });
    });

    it("keep the steps of a download open while the other one ends", async () => {
        const { api } = await phone();
        const download = held(api);
        await start("Garden journal");
        await start("Bean rows");
        await fireEvent.click(within(row("Bean rows")).getByRole("button"));
        await screen.findByText("Cloning");

        download.succeed(0);
        await within(row("Garden journal")).findByText("On this phone");

        screen.getByText("Cloning");
        download.succeed(1);
        await waitFor(() => expect(screen.queryByText("Cloning")).toBeNull());
        await within(row("Bean rows")).findByText("On this phone");
    });

    it("show the color of the repo in the steps of its download", async () => {
        const { api } = await phone();
        held(api);
        await start("Garden journal");

        await fireEvent.click(within(row("Garden journal")).getByRole("button"));
        await screen.findByText("Cloning");

        const mark = document.querySelector<HTMLElement>(".status .mark");
        expect(mark?.style.background).toBe("var(--color-leaf)");
    });

    it("show a download again after the window was built again", async () => {
        const { api, world, view } = await phone();
        const download = held(api);
        await start("Garden journal");

        view.unmount();
        render(AppShell, { props: { services: world.services } });

        await screen.findByRole("heading", { name: "Your notebooks" });
        await within(row("Garden journal")).findByText("Connecting");
        download.succeed();
        await within(row("Garden journal")).findByText("On this phone");
    });

    it("go on to Folium with the back button when a repo is there", async () => {
        await phone();
        // With no repo, Android takes the gesture and puts Folium away.
        expect(android.back).toBeNull();
        await start("Garden journal");
        await within(row("Garden journal")).findByText("On this phone");

        await waitFor(() => expect(android.back).not.toBeNull());
        android.back!();

        await waitFor(() =>
            expect(screen.queryByRole("heading", { name: "Your notebooks" })).toBeNull(),
        );
    });

    it("never open when Folium starts with a repo", async () => {
        await phone({ repos: true });

        expect(screen.queryByRole("heading", { name: "Your notebooks" })).toBeNull();
    });

    it("show below the repos in Settings and download from there", async () => {
        const { api, world } = await phone({ repos: true, waiting: [BEANS] });
        await world.services.tabs.open({ kind: "repos", repoId: FakeApi.REPO_ID });
        await screen.findByText("Sync server (optional)");
        const download = held(api);

        await start("Bean rows");

        expect(clone(download.requests[0]).waiting).toBe("beans");
        await within(row("Bean rows")).findByText("Connecting");
    });

    it("leave the list only after a question that names what stays", async () => {
        const { api } = await phone();
        const remove = vi.spyOn(api, "removeWaitingRepo");
        await press(row("Bean rows"), "Download");

        await press(row("Bean rows"), "Remove from the list");
        const question = await screen.findByRole("alertdialog");
        within(question).getByText(/The notebook and its server stay as they are\./);
        await press(question, "Cancel");
        expect(remove).not.toHaveBeenCalled();

        await press(row("Bean rows"), "Remove from the list");
        await press(await screen.findByRole("alertdialog"), "Remove");

        await waitFor(() =>
            expect(screen.queryByRole("listitem", { name: "Bean rows" })).toBeNull(),
        );
        expect(remove).toHaveBeenCalledWith("beans");
    });

    it("give way to the first start when the list is emptied", async () => {
        await phone({ waiting: [BEANS] });
        await press(row("Bean rows"), "Download");

        await press(row("Bean rows"), "Remove from the list");
        await press(await screen.findByRole("alertdialog"), "Remove");

        await screen.findByText("Start your notebook");
        expect(screen.queryByRole("button", { name: "Back to your notebooks" })).toBeNull();
    });

    it("can be left for the first start, and come back", async () => {
        await phone();

        await fireEvent.click(screen.getByRole("button", { name: "Set up another notebook" }));
        await screen.findByText("Start your notebook");
        expect(screen.queryByRole("heading", { name: "Your notebooks" })).toBeNull();

        await fireEvent.click(screen.getByRole("button", { name: "Back to your notebooks" }));
        await screen.findByRole("heading", { name: "Your notebooks" });
    });

    it("say on the finished row and in Settings that the branch is gone", async () => {
        const { api, world } = await phone();
        api.missingBranches.set("beans", { wanted: "beds", used: "main" });
        const said = "The branch beds is not on the server any more. Folium uses main.";

        await start("Bean rows");

        await within(row("Bean rows")).findByText(said);
        expect(screen.queryByRole("status", { name: said })).toBeNull();
        expect(document.querySelector(".folium-toast")).toBeNull();

        await fireEvent.click(screen.getByRole("button", { name: "Open Folium" }));
        await world.services.tabs.open({ kind: "repos", repoId: "beans" });
        await screen.findByText("Sync server (optional)");
        screen.getByText(said);
    });

    it("ask for a new code at the sync server, with its address filled in", async () => {
        const { api, world } = await phone({ repos: true, waiting: [] });
        await api.setAppSettings({
            ...(await api.getAppSettings()),
            relay_address: "https://sync.example.org",
        });
        const reason = "Join again with a new code.";
        api.relayStatus = {
            state: { kind: "Failed", reason, join_again: true },
            repos_left_out: 0,
        };
        const join = vi.spyOn(api, "joinRelay");

        await world.services.tabs.open({ kind: "repos", repoId: FakeApi.REPO_ID });

        await screen.findByText(reason);
        const address = await screen.findByRole("textbox", { name: "Server address" });
        await waitFor(() => expect(address).toHaveValue("https://sync.example.org"));
        expect(screen.getByRole("textbox", { name: "Invite code" })).toHaveValue("");
        expect(join).not.toHaveBeenCalled();
    });
});
