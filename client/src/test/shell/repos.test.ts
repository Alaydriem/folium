import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import { open } from "@tauri-apps/plugin-dialog";
import { RestartOffer } from "../../js/app/RestartOffer";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import { FileActions } from "../../js/app/FileActions";
import { FakeApi } from "../fake_api";
import { World } from "./world";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const REPO = FakeApi.REPO_ID;

describe("repos screen", () => {
    let world: World;

    const show = async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.openSettings(null);
        await screen.findByRole("heading", { name: "Settings", level: 1 });
    };
    // The page of the one notebook.
    const showNotebook = async () => {
        await show();
        await world.services.openSettings(REPO);
        await screen.findByRole("heading", { name: "Sample notes", level: 1 });
    };
    const settings = () => get(world.services.repos.repos)[0].settings;

    beforeEach(async () => {
        await World.clear();
        world = new World();
    });

    it("adds the folder that is picked", async () => {
        vi.mocked(open).mockResolvedValue("C:/samples/book");
        await show();
        await fireEvent.click(screen.getByRole("button", { name: "Open a folder" }));
        await waitFor(() => expect(get(world.services.repos.repos)).toHaveLength(2));
    });

    const setUp = () =>
        world.services.repos.setups.start(REPO, "https://example.test/garden.git", "");

    it("says what sync does beside its switch and turns it on", async () => {
        await world.api.setRepoAddress(REPO, "https://example.test/garden.git");
        await world.api.updateRepo(REPO, "Sample notes", {
            ...(await world.api.listRepos())[0].settings,
            sync_on: false,
        });
        await showNotebook();
        const sync = await screen.findByRole("switch", { name: "Sync" });
        expect(sync).toHaveAccessibleDescription(
            "Folium sends and receives every changed file in this notebook.",
        );
        expect(sync).not.toBeChecked();
        await fireEvent.click(sync);
        await waitFor(() => expect(settings().sync_on).toBe(true));
    });

    it("names the switch Keep versions while there is no address", async () => {
        await showNotebook();
        const keep = await screen.findByRole("switch", { name: "Keep versions" });
        expect(keep).toHaveAccessibleDescription(
            "Folium keeps a version of each changed file here.",
        );
        expect(screen.queryByRole("switch", { name: "Sync" })).toBeNull();
        await fireEvent.click(keep);
        await waitFor(() => expect(settings().sync_on).toBe(true));

        await setUp();
        expect(await screen.findByRole("switch", { name: "Sync" })).toBeChecked();
    });

    it("offers the pauses after typing, and says what leaving a note does", async () => {
        await showNotebook();
        const keep = await screen.findByRole("combobox", { name: "Keep a version" });
        expect(
            screen.getByText("After you stop typing. Leaving the note keeps one at once."),
        ).toBeInTheDocument();
        const choices = within(keep)
            .getAllByRole("option")
            .map((option) => option.textContent);
        expect(choices).toEqual([
            "30 seconds",
            "1 minute",
            "5 minutes",
            "10 minutes",
            "30 minutes",
        ]);
        await fireEvent.change(keep, { target: { value: "600" } });
        await waitFor(() => expect(settings().sync_idle_secs).toBe(600));

        await setUp();
        await screen.findByRole("combobox", { name: "Sync automatically" });
        expect(
            screen.getByText("After you stop typing. Leaving the note sends it at once."),
        ).toBeInTheDocument();
    });

    it("saves the color, the icon, the limit and the name of this device", async () => {
        await showNotebook();
        expect(
            within(screen.getByRole("radiogroup", { name: "Color" })).getAllByRole("radio"),
        ).toHaveLength(12);
        await fireEvent.click(screen.getByRole("radio", { name: "Mint" }));
        await waitFor(() => expect(settings().dye).toBe("Mint"));
        await fireEvent.click(screen.getByRole("button", { name: "Plant" }));
        await waitFor(() => expect(settings().icon).toBe("plant"));
        const limit = screen.getByRole("combobox", { name: "Stop and ask before removing" });
        await fireEvent.change(limit, { target: { value: "50" } });
        await waitFor(() => expect(settings().deletion_limit).toBe(50));
        await world.services.openSettings(null);
        const device = screen.getByRole("textbox", { name: "Name of this device" });
        await fireEvent.change(device, { target: { value: "Desk" } });
        await waitFor(async () =>
            expect((await world.api.getAppSettings()).device_name).toBe("Desk"),
        );
    });

    it("turns the Markdown marks on from its switch, in a note that is open", async () => {
        world.api.changeOnDisk(REPO, "Plan.md", "**Sow** the beans");
        await show();
        await world.services.tabs.open(world.note("Plan.md"), { newTab: true });
        const text = () => document.querySelector(".cm-content")?.textContent;
        await waitFor(() => expect(text()).toBe("Sow the beans"));

        await world.services.openSettings(null);
        const marks = await screen.findByRole("switch", {
            name: "Show Markdown marks at the cursor",
        });
        expect(marks).toHaveAccessibleDescription(
            "Shows signs such as ** and # where the cursor is.",
        );
        await waitFor(() => expect(marks).not.toBeChecked());
        await fireEvent.click(marks);
        await waitFor(async () => expect((await world.api.getAppSettings()).show_marks).toBe(true));

        // The page of the test tells of a new selection inside the call that sets it. No browser
        // does, and the editor refuses it.
        const collapse = vi.spyOn(Selection.prototype, "collapse").mockImplementation(() => {});
        // The signs show only where the cursor is, so the note needs the focus.
        await world.services.tabs.open(world.note("Plan.md"));
        document.querySelector<HTMLElement>(".cm-content")!.focus();
        await waitFor(() => expect(text()).toBe("**Sow** the beans"));
        collapse.mockRestore();
    });

    it("lets pages load external content only from its switch", async () => {
        await show();
        const external = await screen.findByRole("switch", {
            name: "Allow pages to load external content",
        });
        expect(external).toHaveAccessibleDescription(
            "Off: a page in a notebook cannot reach the internet.",
        );
        await waitFor(() => expect(external).not.toBeChecked());

        await fireEvent.click(external);

        await waitFor(async () =>
            expect((await world.api.getAppSettings()).external_content).toBe(true),
        );
        expect(external).toBeChecked();
    });

    it("shows the switch on after a page allowed external content", async () => {
        await show();
        const external = await screen.findByRole("switch", {
            name: "Allow pages to load external content",
        });
        await waitFor(() => expect(external).not.toBeChecked());

        const app = await world.api.getAppSettings();
        await world.api.setAppSettings({ ...app, external_content: true });
        window.dispatchEvent(new CustomEvent(RestartOffer.CHANGED));

        await waitFor(() => expect(external).toBeChecked());
    });

    it("forgets a repo only after a yes", async () => {
        await show();
        await fireEvent.click(screen.getByRole("button", { name: "More for Sample notes" }));
        await fireEvent.click(await screen.findByRole("menuitem", { name: "Remove from Folium" }));
        await fireEvent.click(await screen.findByRole("button", { name: "Keep it" }));
        expect(get(world.services.repos.repos)).toHaveLength(1);
        await fireEvent.click(screen.getByRole("button", { name: "More for Sample notes" }));
        await fireEvent.click(await screen.findByRole("menuitem", { name: "Remove from Folium" }));
        await fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
        await waitFor(() => expect(get(world.services.repos.repos)).toHaveLength(0));
    });

    it("saves a screen of the repo before it is forgotten, and keeps it on failure", async () => {
        await show();
        world.services.flushes.register(
            () => ({ tabId: "x", repoId: REPO, path: "a.md" }),
            () => Promise.reject(new Error("disk full")),
        );
        expect(await world.services.repos.forget(REPO)).toBe(false);
        expect(await world.api.listRepos()).toHaveLength(1);
    });

    it("keeps the clone form and shows a failure inside it", async () => {
        const add = vi.spyOn(world.api, "addRepo").mockRejectedValue("the address did not answer");
        await show();
        await fireEvent.click(screen.getByRole("button", { name: "Clone a notebook" }));
        const form = await screen.findByRole("dialog", { name: "Clone a notebook" });
        await fireEvent.input(within(form).getByLabelText("Address"), {
            target: { value: "https://example.test/notes.git" },
        });
        await fireEvent.click(within(form).getByRole("button", { name: "Clone" }));
        expect(await within(form).findByRole("alert")).toHaveTextContent(
            "the address did not answer",
        );
        expect(within(form).getByLabelText("Address")).toHaveValue(
            "https://example.test/notes.git",
        );
        expect(add).toHaveBeenCalledWith({
            kind: "Clone",
            url: "https://example.test/notes.git",
            root: null,
            token: null,
            clone_id: expect.any(String),
            sync: true,
        });
    });

    it("saves an access token and does not show it again", async () => {
        const save = vi.spyOn(world.api, "setRepoToken");
        await world.api.setRepoAddress(REPO, "https://example.test/garden.git");
        await showNotebook();
        const token = await screen.findByLabelText("Access token");
        await fireEvent.input(token, { target: { value: "made-up-token" } });
        await fireEvent.click(screen.getByRole("button", { name: "Save token" }));
        await waitFor(() => expect(save).toHaveBeenCalledWith(REPO, "made-up-token"));
        await waitFor(() => expect(token).toHaveValue(""));
    });

    const addressField = () => screen.findByRole("textbox", { name: "Address" });
    const saveAddress = () => screen.getByRole("button", { name: "Save address" });
    const ADDRESS = "https://example.test/garden.git";

    it("shows the address of the repo and saves a new one", async () => {
        await world.api.setRepoAddress(REPO, ADDRESS);
        const save = vi.spyOn(world.api, "setRepoAddress");
        await showNotebook();
        const field = await addressField();
        await waitFor(() => expect(field).toHaveValue(ADDRESS));
        expect(field).toHaveAttribute("inputmode", "url");
        expect(screen.getByRole("group", { name: "Sync" })).toHaveTextContent(
            "The git repository that this notebook syncs with.",
        );
        expect(saveAddress()).toBeDisabled();
        await fireEvent.input(field, { target: { value: "https://other.test/garden.git" } });
        await fireEvent.click(saveAddress());
        await waitFor(() =>
            expect(save).toHaveBeenCalledWith(REPO, "https://other.test/garden.git"),
        );
        await waitFor(() =>
            expect(document.body).toHaveTextContent(
                "Saved. The old token or login is not used for this address.",
            ),
        );
    });

    it("turns sync on with the first address, after the step for name and email", async () => {
        world.api.identity = { name: null, email: null };
        const save = vi.spyOn(world.api, "setRepoAddress");
        await showNotebook();
        void world.services.repos.saveAddress(REPO, ADDRESS);
        await screen.findByRole("heading", { name: "Your name and email address" });
        expect(save).not.toHaveBeenCalled();
        await fireEvent.click(screen.getByRole("button", { name: "Not now" }));
        await waitFor(() => expect(settings().sync_on).toBe(true));
        expect(save).toHaveBeenCalledWith(REPO, ADDRESS);
    });

    // An address and the switch off, as a person can leave a notebook.
    const addressedAndOff = async () => {
        await world.api.setRepoAddress(REPO, "https://example.test/old.git");
        await world.api.updateRepo(REPO, "Sample notes", {
            ...(await world.api.listRepos())[0].settings,
            sync_on: false,
        });
    };

    it("shows why an address was refused and keeps what was typed", async () => {
        await addressedAndOff();
        await showNotebook();
        const field = await addressField();
        await waitFor(() => expect(field).toHaveValue("https://example.test/old.git"));
        const typed = "https://someone:made-up@example.test/garden.git";
        await fireEvent.input(field, { target: { value: typed } });
        await fireEvent.click(saveAddress());
        expect(await screen.findByRole("alert")).toHaveTextContent("login or a token");
        expect(field).toHaveValue(typed);
        expect(settings().sync_on).toBe(false);
    });

    it("shows the branch of a repo that syncs", async () => {
        await world.api.updateRepo(REPO, "Sample notes", {
            ...(await world.api.listRepos())[0].settings,
            sync_on: true,
            sync_branch: "main",
        });
        await showNotebook();
        const branch = await screen.findByRole("group", { name: "Sync" });
        expect(branch).toHaveTextContent("Branch");
        expect(branch).toHaveTextContent("main");
    });

    it("asks before it removes a repo from the settings", async () => {
        await showNotebook();
        await fireEvent.click(await screen.findByRole("button", { name: "Remove from Folium" }));
        await fireEvent.click(await screen.findByRole("button", { name: "Keep it" }));
        expect(get(world.services.repos.repos)).toHaveLength(1);
    });

    const DEVICE = [
        ["textbox", "Name of this device"],
        ["textbox", "Your name"],
        ["textbox", "Your email address"],
        ["switch", "Show Markdown marks at the cursor"],
        ["switch", "Allow pages to load external content"],
        ["switch", "Keep Folium by the clock"],
        ["switch", "Start with Windows"],
        ["switch", "Sync all notebooks"],
        ["radiogroup", "Note width"],
        ["combobox", "Order of files"],
        ["group", "Sync server (optional)"],
    ] as const;

    it("has the settings of the device on their page and not in a notebook", async () => {
        await show();
        for (const [role, name] of DEVICE) {
            expect(await screen.findByRole(role, { name })).toBeInTheDocument();
        }
        const email = screen.getByRole("textbox", { name: "Your email address" });
        expect(email).toHaveAttribute("inputmode", "email");
        expect(screen.queryByRole("switch", { name: "Sync" })).toBeNull();
        await world.services.openSettings(REPO);
        await screen.findByRole("heading", { name: "Sample notes", level: 1 });
        for (const [role, name] of DEVICE) {
            expect(screen.queryByRole(role, { name })).toBeNull();
        }
    });

    it("goes from the list to a notebook and back", async () => {
        await show();
        await fireEvent.click(
            within(screen.getByRole("main")).getByRole("button", { name: /^Sample notes/ }),
        );
        await screen.findByRole("heading", { name: "Sample notes", level: 1 });
        await fireEvent.click(screen.getByRole("button", { name: "All settings" }));
        await screen.findByRole("heading", { name: "Settings", level: 1 });
    });

    it("keeps what was typed when the page changes and sync changes, but no token", async () => {
        const other = await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/work",
            sync: false,
            make: false,
        });
        await addressedAndOff();
        await showNotebook();
        const first = await addressField();
        await waitFor(() => expect(first).toHaveValue("https://example.test/old.git"));
        await fireEvent.input(await addressField(), { target: { value: ADDRESS } });
        await fireEvent.input(screen.getByLabelText("Access token"), {
            target: { value: "made-up-token" },
        });
        await world.services.openSettings(other.id);
        await screen.findByRole("heading", { name: "work", level: 1 });
        world.api.setSyncState(REPO, { kind: "Running" });
        await world.services.openSettings(REPO);
        expect(await addressField()).toHaveValue(ADDRESS);
        const tokens = document.querySelectorAll<HTMLInputElement>('input[type="password"]');
        expect(Array.from(tokens, (input) => input.value)).not.toContain("made-up-token");
    });

    it("brings the color into view when it was asked for", async () => {
        const seen: (string | null)[] = [];
        HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
            seen.push(this.getAttribute("data-part"));
        };
        await show();
        await world.services.openSettings(REPO, "color");
        await waitFor(() => expect(seen).toContain("color"));
        delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    });

    it("turns all sync off and on, and leaves each notebook as it is", async () => {
        await show();
        const all = await screen.findByRole("switch", { name: "Sync all notebooks" });
        expect(all).toHaveAccessibleDescription(
            "Hidden notebooks sync too. You can turn off one notebook in its own settings.",
        );
        await waitFor(() => expect(all).toBeChecked());
        await fireEvent.click(all);
        await waitFor(async () =>
            expect((await world.api.getAppSettings()).sync_paused).toBe(true),
        );
        await waitFor(() => expect(all).not.toBeChecked());
        expect(get(world.services.repos.paused)).toBe(true);
        expect(settings().sync_on).toBe(false);
        await fireEvent.click(all);
        await waitFor(() => expect(get(world.services.repos.paused)).toBe(false));
    });

    it("reads the name again when the page is seen again", async () => {
        world.api.changeOnDisk(REPO, "Plan.md", "words");
        await show();
        const name = await screen.findByRole("textbox", { name: "Your name" });
        await world.services.tabs.open(world.note("Plan.md"), { newTab: true });
        await world.services.repos.author.save("Made Up", "made@up.invalid");

        await world.services.openSettings(null);

        await waitFor(() => expect(name).toHaveValue("Made Up"));
    });

    it("saves a field of the second notebook and leaves the first", async () => {
        const other = await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/work",
            sync: false,
            make: false,
        });
        await showNotebook();
        const first = { ...settings() };
        await world.services.openSettings(other.id);
        await screen.findByRole("heading", { name: "work", level: 1 });
        await fireEvent.change(screen.getByRole("textbox", { name: "Text of a version" }), {
            target: { value: "made up words" },
        });
        const second = () =>
            get(world.services.repos.repos).find((repo) => repo.id === other.id)!.settings;
        await waitFor(() => expect(second().commit_message).toBe("made up words"));
        expect(settings()).toEqual(first);
    });

    it("reads the address again when the page of a notebook comes back", async () => {
        await addressedAndOff();
        await showNotebook();
        const field = await addressField();
        await waitFor(() => expect(field).toHaveValue("https://example.test/old.git"));
        await world.services.openSettings(null);
        await world.api.setRepoAddress(REPO, ADDRESS);

        await world.services.openSettings(REPO);

        await waitFor(() => expect(field).toHaveValue(ADDRESS));
    });

    it("keeps one settings tab", async () => {
        await show();
        await new FileActions(world.services).settings(REPO);
        await screen.findByRole("heading", { name: "Sample notes", level: 1 });
        const open = get(world.services.tabs.state).tabs.filter(
            (tab) => TabState.target(tab)?.kind === "repos",
        );
        expect(open).toHaveLength(1);
    });

    it("starts with three ways to get a notebook and clones with an empty address", async () => {
        await world.api.removeRepo(REPO);
        render(AppShell, { props: { services: world.services } });
        await screen.findByRole("heading", { name: "Start your notebook" });
        expect(screen.getByRole("button", { name: "Choose folder" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Start a notebook" })).toBeInTheDocument();
        await fireEvent.click(screen.getByRole("button", { name: "Clone" }));
        const form = await screen.findByRole("dialog", { name: "Clone a notebook" });
        expect(within(form).getByLabelText("Address")).toHaveValue("");
    });
});

describe("the address that cannot be read", () => {
    it("leaves the rows of the address and the token in place", async () => {
        await World.clear();
        const world = new World();
        vi.spyOn(world.api, "repoAddress").mockRejectedValue("the folder is not there");
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));

        await world.services.openSettings(FakeApi.REPO_ID);

        expect(await screen.findByRole("textbox", { name: "Address" })).toBeInTheDocument();
        expect(screen.getByLabelText("Access token")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Set up sync" })).toBeNull();
    });
});
