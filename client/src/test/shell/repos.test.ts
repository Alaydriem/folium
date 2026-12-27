import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import { open } from "@tauri-apps/plugin-dialog";
import { RestartOffer } from "../../js/app/RestartOffer";
import AppShell from "../../components/shell/AppShell.svelte";
import { FakeApi } from "../fake_api";
import { World } from "./world";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const REPO = FakeApi.REPO_ID;

describe("repos screen", () => {
    let world: World;

    const show = async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.tabs.open({ kind: "repos", repoId: "" });
        await screen.findByRole("heading", { name: "Repos" });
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

    it("says what sync does beside its switch and turns it on", async () => {
        await show();
        const sync = await screen.findByRole("switch", { name: "Sync" });
        expect(sync).toHaveAccessibleDescription(
            "Folium commits and pushes every changed file in this repo.",
        );
        expect(sync).not.toBeChecked();
        await fireEvent.click(sync);
        await waitFor(() => expect(settings().sync_on).toBe(true));
    });

    it("saves the color, the limit and the name of this device", async () => {
        await show();
        await fireEvent.click(await screen.findByRole("radio", { name: "Red" }));
        await waitFor(() => expect(settings().color).toBe("Red"));
        const limit = screen.getByRole("combobox", { name: "Stop and ask before removing" });
        await fireEvent.change(limit, { target: { value: "50" } });
        await waitFor(() => expect(settings().deletion_limit).toBe(50));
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

        await world.services.tabs.open({ kind: "repos", repoId: "" });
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
            "Pages can then load scripts, pictures and data from the internet.",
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
        await fireEvent.click(screen.getByRole("button", { name: "Clone from a link" }));
        const form = await screen.findByRole("dialog", { name: "Clone from a link" });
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
        await show();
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
        await show();
        const field = await addressField();
        await waitFor(() => expect(field).toHaveValue(ADDRESS));
        expect(screen.getByRole("group", { name: "Sync" })).toHaveTextContent(
            "The repo on GitHub or another git server that this repo syncs with.",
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
        await show();
        await fireEvent.input(await addressField(), { target: { value: ADDRESS } });
        await fireEvent.click(saveAddress());
        await screen.findByRole("heading", { name: "Your name and email address" });
        expect(save).not.toHaveBeenCalled();
        await fireEvent.click(screen.getByRole("button", { name: "Not now" }));
        await waitFor(() => expect(settings().sync_on).toBe(true));
        expect(save).toHaveBeenCalledWith(REPO, ADDRESS);
    });

    it("shows why an address was refused and keeps what was typed", async () => {
        await show();
        const field = await addressField();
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
        await show();
        const branch = await screen.findByRole("group", { name: "Sync" });
        expect(branch).toHaveTextContent("Branch");
        expect(branch).toHaveTextContent("main");
    });

    it("asks before it removes a repo from the settings", async () => {
        await show();
        await fireEvent.click(await screen.findByRole("button", { name: "Remove from Folium" }));
        await fireEvent.click(await screen.findByRole("button", { name: "Keep it" }));
        expect(get(world.services.repos.repos)).toHaveLength(1);
    });

    it("starts with three ways to add a repo and keeps the address that was typed", async () => {
        await world.api.removeRepo(REPO);
        render(AppShell, { props: { services: world.services } });
        await fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
        await screen.findByRole("heading", { name: "Where are your notes?" });
        expect(screen.getByRole("button", { name: "Choose folder" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "New repo" })).toBeInTheDocument();
        await fireEvent.input(screen.getByLabelText("Address"), {
            target: { value: "https://example.test/notes.git" },
        });
        await fireEvent.click(screen.getByRole("button", { name: "Clone" }));
        const form = await screen.findByRole("dialog", { name: "Clone from a link" });
        expect(within(form).getByLabelText("Address")).toHaveValue(
            "https://example.test/notes.git",
        );
    });
});
