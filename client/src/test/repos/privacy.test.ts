import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const QUESTION = "Share anonymous usage data?";
const HEADING = "Start your notebook";

// Long enough for each read of the fake to end.
const settled = () => new Promise((done) => setTimeout(done));

const show = async (api: FakeApi) => {
    const world = new World(false, false, true, api);
    const view = render(AppShell, { props: { services: world.services } });
    await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    return { world, api, view };
};

// A device with no notebook.
const firstStart = async (api = new FakeApi()) => {
    await api.removeRepo(FakeApi.REPO_ID);
    const shown = await show(api);
    await screen.findByRole("heading", { name: HEADING });
    return shown;
};

const privacy = async (api = new FakeApi()) => {
    const shown = await show(api);
    await shown.world.services.openSettings(null);
    const group = await screen.findByRole("group", { name: "Privacy" });
    return { ...shown, group };
};

const change = async (api: FakeApi, values: object) =>
    api.setAppSettings({ ...(await api.getAppSettings()), ...values });

const toggle = (name: string) => screen.getByRole("switch", { name });
// A switch can be pressed once the saved settings were read.
const ready = async (name: string) => {
    await waitFor(() => expect(toggle(name)).toBeEnabled());
    return toggle(name);
};
const press = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

describe("the question about usage data", () => {
    beforeEach(() => World.clear());
    afterEach(() => vi.restoreAllMocks());

    it("asks_once_at_the_first_start", async () => {
        const { api, view } = await firstStart();
        await screen.findByText(QUESTION);
        screen.getByText("Never your notes or their names.");
        await press("No thanks");
        await waitFor(() => expect(screen.queryByText(QUESTION)).toBeNull());
        view.unmount();

        await show(api);
        await screen.findByRole("heading", { name: HEADING });
        await settled();

        expect(screen.queryByText(QUESTION)).toBeNull();
    });

    it.each([
        ["Share", true],
        ["No thanks", false],
    ])("share_and_no_thanks_end_the_question: %s", async (name, shared) => {
        const { api } = await firstStart();
        await screen.findByText(QUESTION);
        // A change that was saved after the question showed.
        await change(api, { crash_reports: false });

        await press(name);

        await waitFor(() => expect(screen.queryByText(QUESTION)).toBeNull());
        expect(await api.getAppSettings()).toMatchObject({
            usage_data: shared,
            crash_reports: false,
        });
    });

    it("stays and says so when the answer could not be saved", async () => {
        const { api } = await firstStart();
        await screen.findByText(QUESTION);
        vi.spyOn(api, "setAppSettings").mockRejectedValueOnce("the answer was not saved");

        await press("Share");

        await screen.findByRole("alert");
        screen.getByText("the answer was not saved");
        screen.getByText(QUESTION);
        expect((await api.getAppSettings()).usage_data).toBeNull();
    });

    it("a_device_with_notebooks_is_not_asked", async () => {
        const { api, group } = await privacy();
        await ready("Share usage data");

        expect(screen.queryByText(QUESTION)).toBeNull();
        expect(within(group).getByRole("switch", { name: "Share usage data" })).not.toBeChecked();
        expect((await api.getAppSettings()).usage_data).toBeNull();
    });

    it("the_question_does_not_stop_the_start", async () => {
        const { api } = await firstStart();
        await screen.findByText(QUESTION);

        await press("Clone");
        const form = await screen.findByRole("dialog", { name: "Clone a notebook" });
        within(form).getByLabelText("Address");
        await fireEvent.keyDown(form, { key: "Escape" });
        await press("Start a notebook");
        await fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Garden" } });
        const make = screen.getByRole("button", { name: "Create" });
        await waitFor(() => expect(make).toBeEnabled());
        await fireEvent.click(make);

        await screen.findByRole("tab", { name: "Untitled" });
        expect((await api.getAppSettings()).usage_data).toBeNull();
    });
});

describe("the Privacy settings", () => {
    beforeEach(() => World.clear());
    afterEach(() => vi.restoreAllMocks());

    it("stand after Pages, with the saved choices", async () => {
        const api = new FakeApi();
        await change(api, { crash_reports: false, usage_data: true });
        vi.spyOn(api, "installationId").mockResolvedValue("3f9c21ab-0000-4000-8000-000000000000");
        const { group } = await privacy(api);

        const pages = screen.getByRole("group", { name: "Pages" });
        expect(pages.compareDocumentPosition(group)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        await ready("Send crash reports");
        expect(toggle("Send crash reports")).not.toBeChecked();
        expect(toggle("Share usage data")).toBeChecked();
        within(group).getByText("What failed and where in the code.");
        within(group).getByText("That Folium is used, clones, sync servers.");
        await within(group).findByText("Installation ID 3f9c-21ab");
    });

    it("saves only its own choice over what was saved since it was read", async () => {
        const { api } = await privacy();
        await ready("Send crash reports");
        await change(api, { usage_data: true, show_marks: true });

        await fireEvent.click(toggle("Send crash reports"));

        await waitFor(() => expect(toggle("Send crash reports")).not.toBeChecked());
        expect(toggle("Share usage data")).toBeChecked();
        expect(await api.getAppSettings()).toMatchObject({
            crash_reports: false,
            usage_data: true,
            show_marks: true,
        });
    });

    it("keeps both choices when the second is pressed before the first is saved", async () => {
        const { api } = await privacy();
        await ready("Send crash reports");
        const save = api.setAppSettings.bind(api);
        vi.spyOn(api, "setAppSettings").mockImplementation(async (settings) => {
            await settled();
            return save(settings);
        });

        await fireEvent.click(toggle("Send crash reports"));
        await fireEvent.click(toggle("Share usage data"));

        await waitFor(() => expect(toggle("Share usage data")).toBeChecked());
        expect(await api.getAppSettings()).toMatchObject({
            crash_reports: false,
            usage_data: true,
        });
    });

    it("a_switch_that_could_not_be_saved_goes_back_and_says_so", async () => {
        const { api, group } = await privacy();
        await ready("Send crash reports");
        vi.spyOn(api, "setAppSettings").mockRejectedValue("the choice was not saved");

        await fireEvent.click(toggle("Send crash reports"));

        const alert = await within(group).findByRole("alert");
        expect(alert).toHaveTextContent("the choice was not saved");
        expect(toggle("Send crash reports")).toBeChecked();
        await fireEvent.click(toggle("Share usage data"));
        await settled();
        expect(toggle("Share usage data")).not.toBeChecked();
    });

    it("a_new_id_shows_at_once", async () => {
        const api = new FakeApi();
        vi.spyOn(api, "installationId").mockResolvedValue("3f9c21ab-0000-4000-8000-000000000000");
        vi.spyOn(api, "renewInstallationId").mockResolvedValue(
            "8d01e4c7-0000-4000-8000-000000000000",
        );
        const { group } = await privacy(api);
        await within(group).findByText("Installation ID 3f9c-21ab");

        await press("Make a new one");

        await within(group).findByText("Installation ID 8d01-e4c7");
    });

    it("the_copy_button_gives_the_full_id_also_of_a_new_one", async () => {
        const first = "3f9c21ab-0000-4000-8000-000000000000";
        const second = "8d01e4c7-0000-4000-8000-000000000000";
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: { writeText },
        });
        const api = new FakeApi();
        vi.spyOn(api, "installationId").mockResolvedValue(first);
        vi.spyOn(api, "renewInstallationId").mockResolvedValue(second);
        const { group } = await privacy(api);
        await within(group).findByText("Installation ID 3f9c-21ab");

        await press("Copy the Installation ID");
        await screen.findByText("Copied");
        expect(writeText).toHaveBeenLastCalledWith(first);

        await press("Make a new one");
        await within(group).findByText("Installation ID 8d01-e4c7");
        await press("Copy the Installation ID");
        expect(writeText).toHaveBeenLastCalledWith(second);
    });
});
