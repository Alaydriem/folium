import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneShell } from "../../components/phone/PhoneShell";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import SetupScreen from "../../components/screens/SetupScreen.svelte";
import type { SetupFailure, SetupOutcome } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import NotebooksHarness from "../phone/NotebooksHarness.svelte";
import PageHarness from "../phone/PageHarness.svelte";
import { World } from "../shell/world";

const ADDRESS = "https://git.example.com/you/garden.git";
const TOKEN = "made-up-token";
const PAGE = "Set up sync";

let world: World;
let garden: string;
let end: (outcome: SetupOutcome) => Promise<void>;

async function prepare(mobile = false): Promise<void> {
    await World.clear();
    world = new World(mobile);
    garden = (await world.api.addRepo({ kind: "New", root: "C:/samples/Garden" })).id;
    end = undefined as unknown as typeof end;
    const connect = world.api.connectSync.bind(world.api);
    vi.spyOn(world.api, "connectSync").mockImplementation(
        (request) =>
            new Promise<SetupOutcome>((resolve) => {
                end = async (outcome) => {
                    world.api.setupOutcome = outcome;
                    resolve(await connect(request));
                };
            }),
    );
}

// Long enough for a move that would be wrong to happen.
const settle = () => new Promise((done) => setTimeout(done, 100));

async function show(): Promise<void> {
    render(AppShell, { props: { services: world.services } });
    await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    await world.services.repos.select(garden);
}

async function menuOf(name: string) {
    await fireEvent.click(await screen.findByRole("button", { name: `Menu of ${name}` }));
    return within(screen.getByRole("menu", { name }));
}

const target = () => TabState.target(world.services.tabs.activeTab());
const address = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Address" });
const tokenField = () => screen.getByLabelText<HTMLInputElement>("Access token");
const button = (name: string) => screen.getByRole("button", { name });
const type = (field: HTMLInputElement, value: string) =>
    fireEvent.input(field, { target: { value } });

async function open(): Promise<void> {
    await show();
    await world.services.setUpSync(garden);
    await screen.findByRole("textbox", { name: "Address" });
}

async function connect(typed = ADDRESS, token = TOKEN): Promise<void> {
    await type(address(), typed);
    if (token) await type(tokenField(), token);
    await fireEvent.click(button("Connect"));
    await waitFor(() => expect(end).toBeDefined());
}

async function fail(failure: SetupFailure): Promise<HTMLElement> {
    await end({ kind: "Failed", failure });
    return screen.findByRole("alert");
}

describe("the page Set up sync", () => {
    beforeEach(() => prepare());

    it("says what to do", async () => {
        await open();

        const body = document.body;
        expect(body).toHaveTextContent(
            "Keep this notebook on all your devices, with any git server.",
        );
        expect(body).toHaveTextContent("Make an empty repository at the git server that you use.");
        expect(body).toHaveTextContent("Paste its address here.");
        expect(body).toHaveTextContent("Paste an access token that may write to it.");
        expect(body).toHaveTextContent(
            "An address with ssh:// or git@ uses the key of this PC and needs no token.",
        );
        expect(body).toHaveTextContent(
            "Folium keeps the token in the password store of this PC. It is not shown again.",
        );
        expect(tokenField()).toHaveAttribute("placeholder", "Paste the token");
        expect(tokenField()).toHaveAttribute("type", "password");
    });

    it("has Connect off without an address, and without a token for a web address", async () => {
        await open();
        expect(button("Connect")).toBeDisabled();

        await type(address(), ADDRESS);
        expect(button("Connect")).toBeDisabled();

        await type(tokenField(), TOKEN);
        expect(button("Connect")).toBeEnabled();
    });

    it.each(["ssh://git@git.example.com/garden.git", "git@git.example.com:you/garden.git"])(
        "asks for no token for %s",
        async (ssh) => {
            await open();
            await type(address(), ssh);

            expect(screen.queryByLabelText("Access token")).toBeNull();
            await fireEvent.click(button("Connect"));
            await waitFor(() =>
                expect(world.api.connectSync).toHaveBeenCalledWith({
                    repo_id: garden,
                    address: ssh,
                    token: null,
                }),
            );
            expect(await screen.findByText("Server found")).toBeInTheDocument();
            expect(screen.queryByText("Token accepted")).toBeNull();
        },
    );

    it("shows each step, a percent and Cancel while it connects", async () => {
        await open();
        await connect();

        expect(await screen.findByText("Server found")).toBeInTheDocument();
        expect(screen.getByText("Token accepted")).toBeInTheDocument();
        expect(screen.getByText("Sending your notebook")).toBeInTheDocument();
        expect(screen.getByText("git.example.com/you/garden")).toBeInTheDocument();
        expect(screen.getByText("You can leave this page. It goes on.")).toBeInTheDocument();
        const now = () => screen.getByRole("listitem", { current: "step" });
        expect(now()).toHaveTextContent("Server found");

        world.api.events.emitSyncSetup({ repo_id: garden, phase: "Sending", done: 88, total: 142 });

        await waitFor(() => expect(now()).toHaveTextContent("61%"));
        expect(now()).toHaveTextContent("Sending your notebook");
        expect(document.body).not.toHaveTextContent("142");
        expect(within(now()).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "88");
        expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
        expect(screen.queryByRole("textbox", { name: "Address" })).toBeNull();
    });

    it("goes on when it is closed, and shows the same step when it is opened again", async () => {
        await open();
        await connect();
        world.api.events.emitSyncSetup({ repo_id: garden, phase: "Sending", done: 1, total: 4 });
        await world.services.tabs.close(get(world.services.tabs.state).activeId!);

        await world.services.setUpSync(garden);

        expect(await screen.findByText("25%")).toBeInTheDocument();
    });

    it("says nothing after Cancel, keeps the address and empties the token", async () => {
        const cancel = vi.spyOn(world.api, "cancelConnect");
        await open();
        await connect();
        await fireEvent.click(button("Cancel"));
        expect(cancel).toHaveBeenCalledWith(garden);

        await end({ kind: "Stopped" });

        await waitFor(() => expect(address()).toHaveValue(ADDRESS));
        expect(tokenField()).toHaveValue("");
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("says In sync when a canceled setup was taken all the same", async () => {
        await open();
        await connect();
        await fireEvent.click(button("Cancel"));

        await end({ kind: "Done" });

        expect(await screen.findByRole("heading", { name: "In sync" })).toBeInTheDocument();
    });

    it("goes to the settings of the notebook when it is done", async () => {
        await open();
        await connect();

        await end({ kind: "Done" });

        await waitFor(() => expect(target()?.kind).toBe("repos"));
        expect(await screen.findByRole("textbox", { name: "Address" })).toHaveValue(ADDRESS);
        expect(await screen.findByText("In sync")).toBeInTheDocument();
    });

    it("says that the rest is sent later", async () => {
        await open();
        await connect();

        await end({ kind: "SendsLater" });

        expect(
            await screen.findByText("The connection was lost. Folium sends the rest by itself."),
        ).toBeInTheDocument();
    });

    it("says what waits for the person, with the way to the Sync page", async () => {
        await open();
        await connect();
        world.api.setSyncState(garden, {
            kind: "NeedsYou",
            deletions: null,
            conflicts: [],
            author_missing: true,
        });

        await end({ kind: "SendsLater" });

        const main = within(screen.getByRole("main"));
        const go = await main.findByRole("button", { name: "Open the Sync page" });
        expect(main.getByText("Add your name to sync")).toBeInTheDocument();
        expect(screen.queryByText(/connection was lost/)).toBeNull();
        await fireEvent.click(go);
        await waitFor(() => expect(target()?.kind).toBe("sync"));
    });

    it("shows the notebook with its colored tile while it connects", async () => {
        await open();
        await connect();

        const name = await screen.findByText("Garden", { selector: ".head .name" });

        expect(name.closest(".head")!.querySelector(".sign .mark")).not.toBeNull();
    });

    it.each<[SetupFailure, string, string]>([
        [
            { kind: "Token", missing: false },
            "The server refused this token.",
            "Make a new token that may write to this repository, and paste it below.",
        ],
        [{ kind: "Token", missing: true }, "This server needs an access token.", ""],
        [
            { kind: "Unreachable", host: "git.example.com" },
            "Folium cannot reach git.example.com.",
            "Look at your network and at the address, then try again. " +
                "Your notes are safe on this device.",
        ],
        [
            { kind: "Occupied" },
            "There are already files at this address.",
            "Paste the address of an empty repository. " +
                "If it is a notebook that you have already, clone it.",
        ],
        [
            { kind: "NoRepository" },
            "There is no repository at this address, or the token cannot see it.",
            "",
        ],
        [{ kind: "Key" }, "The server did not take the key of this PC.", ""],
        [
            { kind: "Certificate" },
            "The server's certificate is not trusted.",
            "Check the remote address, or the certificate of the server.",
        ],
        [
            { kind: "Address", message: "Words from Rust about it." },
            "Words from Rust about it.",
            "",
        ],
        [{ kind: "Other", message: "Other words from Rust." }, "Other words from Rust.", ""],
    ])("says the fault %o and keeps what was typed", async (failure, title, line) => {
        await open();
        await connect();

        const alert = await fail(failure);

        expect(within(alert).getByText(title)).toBeInTheDocument();
        expect(alert).toHaveTextContent((title + " " + line).trim());
        expect(address()).toHaveValue(ADDRESS);
        expect(tokenField()).toHaveValue(TOKEN);
        expect(alert.compareDocumentPosition(address())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(button("Try again")).toBeEnabled();
        const second = screen.queryByRole("button", { name: "Clone it as a second notebook" });
        expect(!!second).toBe(failure.kind === "Occupied");
    });

    it("clones it as a second notebook with the address and the token filled in", async () => {
        const stored = vi.spyOn(world.api, "setRepoToken");
        await open();
        await connect();
        await fail({ kind: "Occupied" });

        await fireEvent.click(button("Clone it as a second notebook"));

        const form = await screen.findByRole("dialog", { name: "Clone a notebook" });
        expect(within(form).getByLabelText("Address")).toHaveValue(ADDRESS);
        expect(within(form).getByLabelText("Access token")).toHaveValue(TOKEN);
        expect(stored).not.toHaveBeenCalled();
    });

    it("asks for the name of git first, also when the step was left once", async () => {
        world.api.identity = { name: null, email: null };
        await world.services.repos.author.done();
        await open();
        await type(address(), ADDRESS);
        await type(tokenField(), TOKEN);
        await fireEvent.click(button("Connect"));

        await fireEvent.click(await screen.findByRole("button", { name: "Not now" }));

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "Git needs your name and email address.",
        );
        expect(world.api.connectSync).not.toHaveBeenCalled();
        expect(address()).toHaveValue(ADDRESS);
    });

    it("says that sync is off on this device, with the way to the switch", async () => {
        await open();
        await world.services.repos.setSyncPaused(true);
        await type(address(), ADDRESS);
        await type(tokenField(), TOKEN);

        const main = within(screen.getByRole("main"));
        expect(await main.findByText("Sync is off on this device")).toBeInTheDocument();
        expect(button("Connect")).toBeDisabled();
        await fireEvent.click(main.getByRole("button", { name: "Open settings" }));
        expect(
            await screen.findByRole("switch", { name: "Sync all notebooks" }),
        ).toBeInTheDocument();
    });
});

describe("the page Set up sync on a phone", () => {
    beforeEach(() => prepare(true));

    it("asks for an https address, and names the device", async () => {
        await open();
        expect(document.body).not.toHaveTextContent("uses the key of this PC");
        expect(document.body).toHaveTextContent("password store of this device.");

        await type(address(), "git@git.example.com:you/garden.git");

        expect(
            screen.getByText("Use an address that starts with https:// on this device."),
        ).toBeInTheDocument();
        expect(button("Connect")).toBeDisabled();
        expect(screen.queryByLabelText("Access token")).toBeNull();
    });
});

describe("the ways to Set up sync", () => {
    beforeEach(() => prepare());

    const opened = () => waitFor(() => expect(target()).toEqual({ kind: "setup", repoId: garden }));

    it("stands at the foot of the sidebar when all notebooks are only here", async () => {
        await world.api.removeRepo(FakeApi.REPO_ID);
        await show();
        const side = within(screen.getByRole("navigation", { name: "Sidebar" }));
        expect(await side.findByText("Only on this device")).toBeInTheDocument();

        await fireEvent.click(side.getByRole("button", { name: PAGE }));

        await opened();
        expect(await screen.findByRole("textbox", { name: "Address" })).toBeInTheDocument();
    });

    it("says Connecting at the foot while it connects, and leads back", async () => {
        await world.api.removeRepo(FakeApi.REPO_ID);
        await open();
        await connect();
        await world.services.tabs.close(get(world.services.tabs.state).activeId!);

        const side = within(screen.getByRole("navigation", { name: "Sidebar" }));
        await fireEvent.click(await side.findByRole("button", { name: "Connecting" }));

        await opened();
    });

    it("stands in the menu of the notebook in the place of Sync now", async () => {
        await show();
        const menu = await menuOf("Garden");
        expect(menu.queryByRole("menuitem", { name: "Sync now" })).toBeNull();

        await fireEvent.click(menu.getByRole("menuitem", { name: PAGE }));

        await opened();
    });

    it("stands on the Sync tab", async () => {
        await show();
        await world.services.tabs.reveal({ kind: "sync", repoId: garden });
        await screen.findByRole("heading", { name: "Only on this device" });

        const main = within(screen.getByRole("main"));
        await fireEvent.click(main.getByRole("button", { name: PAGE }));

        await opened();
    });

    it("stands on a card in the settings, in the place of the address and the token", async () => {
        await show();
        await world.services.openSettings(garden);
        const group = await screen.findByRole("group", { name: "Sync" });
        await waitFor(() => expect(group).toHaveTextContent("Only on this device"));
        expect(group).toHaveTextContent(
            "Sync keeps this notebook on all your devices, and keeps its history on a git server.",
        );
        expect(screen.queryByRole("textbox", { name: "Address" })).toBeNull();
        expect(screen.queryByLabelText("Access token")).toBeNull();

        await fireEvent.click(within(group).getByRole("button", { name: PAGE }));

        await opened();
    });

    it("shows none of them for a notebook with an address", async () => {
        await world.api.setRepoAddress(garden, ADDRESS);
        world.api.setSyncState(garden, { kind: "Idle", at_ms: 1, local: false });
        await world.api.removeRepo(FakeApi.REPO_ID);
        await show();
        await world.services.openSettings(garden);
        expect(await screen.findByRole("textbox", { name: "Address" })).toHaveValue(ADDRESS);
        expect(screen.getByLabelText("Access token")).toBeInTheDocument();
        const menu = await menuOf("Garden");
        expect(menu.getByRole("menuitem", { name: "Sync now" })).toBeInTheDocument();
        expect(screen.queryByText("Only on this device")).toBeNull();
        expect(screen.queryByRole("button", { name: PAGE })).toBeNull();
        expect(screen.queryByRole("menuitem", { name: PAGE })).toBeNull();
    });
});

describe("the line under the name on a phone", () => {
    let phone: PhoneShell;

    beforeEach(async () => {
        await prepare(true);
        await world.api.removeRepo(FakeApi.REPO_ID);
        phone = new PhoneShell(world.services);
        phone.start();
        phone.narrow = true;
        await world.services.repos.start();
    });

    const lines = () => render(NotebooksHarness, { props: { services: world.services, phone } });

    it("says Only on this device with Set up sync", async () => {
        lines();
        expect(await screen.findByText("Only on this device")).toBeInTheDocument();

        await fireEvent.click(button(PAGE));

        await waitFor(() => expect(target()).toEqual({ kind: "setup", repoId: garden }));
    });

    it("says Connecting while it runs and In sync after it", async () => {
        lines();
        const run = world.services.repos.setups.start(garden, ADDRESS, TOKEN);
        expect(await screen.findByRole("button", { name: "Connecting" })).toBeInTheDocument();

        await end({ kind: "Done" });
        await run;

        expect(await screen.findByText("In sync")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: PAGE })).toBeNull();
    });
});

describe("the page on a narrow phone", () => {
    let phone: PhoneShell;

    const places = () => get(phone.state).place;

    beforeEach(async () => {
        await prepare(true);
        phone = new PhoneShell(world.services);
        phone.start();
        phone.narrow = true;
        await world.services.repos.start();
        await world.services.setUpSync(garden);
        render(PageHarness, {
            props: {
                services: world.services,
                phone,
                page: SetupScreen as never,
                props: { repoId: garden, path: "", active: true },
            },
        });
        await screen.findByRole("textbox", { name: "Address" });
    });

    it("empties the token after back, though no tab changes", async () => {
        await type(address(), ADDRESS);
        await type(tokenField(), TOKEN);

        await phone.back();

        await waitFor(() => expect(tokenField()).toHaveValue(""));
        expect(address()).toHaveValue(ADDRESS);
    });

    it("takes a login out of the address after back", async () => {
        await type(address(), "https://name:made-up-secret@git.example.com/you/garden.git");

        await phone.back();

        await waitFor(() => expect(address()).toHaveValue(ADDRESS));
    });

    it.each(["inbox", "idea"] as const)(
        "moves nobody who is in the %s, when it ends and when a sync runs later",
        async (view) => {
            await connect();
            phone[view]();

            await end({ kind: "Done" });
            await waitFor(() =>
                expect(get(world.services.repos.setups.jobs)[garden].outcome).not.toBeNull(),
            );
            await settle();
            expect(places()).toEqual({ view });

            world.api.setSyncState(garden, { kind: "Running" });
            await settle();
            expect(places()).toEqual({ view });
        },
    );

    it("goes to the files when it ends while the page is seen", async () => {
        await connect();

        await end({ kind: "Done" });

        await waitFor(() => expect(places()).toEqual({ view: "files" }));
    });
});

describe("a tab that holds more than the setup", () => {
    beforeEach(() => prepare());

    const note = () => ({ kind: "note" as const, repoId: garden, path: "Seed.md" });
    const tabs = () => get(world.services.tabs.state).tabs;
    const kinds = () => world.services.tabs.activeTab()!.history.map((at) => at.kind);

    async function withNote(): Promise<void> {
        world.api.changeOnDisk(garden, "Seed.md", "seed");
        await open();
        await world.services.tabs.open(note());
        expect(kinds()).toEqual(["setup", "note"]);
    }

    it("stays with its note when the page is opened again for a connected notebook", async () => {
        await withNote();
        await world.api.setRepoAddress(garden, ADDRESS);
        world.api.setSyncState(garden, { kind: "Idle", at_ms: 1, local: false });
        const count = tabs().length;

        await world.services.tabs.back();

        expect(await screen.findByRole("heading", { name: "In sync" })).toBeInTheDocument();
        await settle();
        expect(tabs()).toHaveLength(count);
        expect(kinds()).toEqual(["setup", "note"]);
        expect(target()?.kind).toBe("setup");
        expect(button("Notebook settings")).toBeInTheDocument();
    });

    it("says the line of the sync state for a connected notebook that is not idle", async () => {
        await world.api.setRepoAddress(garden, ADDRESS);
        world.api.setSyncState(garden, { kind: "Offline", at_ms: null, unsent: 0 });
        await show();

        await world.services.setUpSync(garden);

        const main = within(screen.getByRole("main"));
        expect(await main.findByRole("heading", { name: "Offline" })).toBeInTheDocument();
        expect(screen.queryByRole("textbox", { name: "Address" })).toBeNull();
    });

    it("does not say In sync for a notebook that was never sent", async () => {
        await world.api.setRepoAddress(garden, ADDRESS);
        world.api.setSyncState(garden, { kind: "Idle", at_ms: null, local: false });
        await show();

        await world.services.setUpSync(garden);

        const main = within(screen.getByRole("main"));
        expect(await main.findByRole("heading", { name: "Not synced yet" })).toBeInTheDocument();
        expect(screen.queryByRole("heading", { name: "In sync" })).toBeNull();
    });

    it("keeps the tab and the note when it ends, with the settings at its place", async () => {
        await withNote();
        await world.services.tabs.back();
        await screen.findByRole("textbox", { name: "Address" });
        await connect();
        const own = world.services.tabs.activeTab()!.id;

        await end({ kind: "Done" });

        await waitFor(() => expect(kinds()).toEqual(["repos", "note"]));
        expect(world.services.tabs.activeTab()!.id).toBe(own);
        expect(target()?.kind).toBe("repos");
    });

    it("closes a tab that holds only the setup when it ends", async () => {
        await open();
        await connect();
        const own = world.services.tabs.activeTab()!.id;

        await end({ kind: "Done" });

        await waitFor(() => expect(tabs().map((tab) => tab.id)).not.toContain(own));
        expect(target()?.kind).toBe("repos");
    });
});
