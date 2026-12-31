import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { open } from "@tauri-apps/plugin-dialog";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const SOIL = "C:\\Users\\sam\\soil-logger";
const BEDS = "C:\\Users\\sam\\garden-beds";

// The settings page of the app, with the settings that were kept before.
const settings = async ({ mobile = false, mac = false, folders = [] as string[] } = {}) => {
    const world = new World(mobile, mac);
    const app = await world.api.getAppSettings();
    await world.api.setAppSettings({ ...app, trusted_folders: folders, show_marks: true });
    render(AppShell, { props: { services: world.services } });
    await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    await world.services.tabs.open({ kind: "repos", repoId: FakeApi.REPO_ID });
    await screen.findByText("Allow pages to load external content");
    const stored = async () => (await world.api.getAppSettings()).trusted_folders;
    return { api: world.api, stored };
};

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const choose = (folder: string | null) => vi.mocked(open).mockResolvedValueOnce(folder);

describe("the settings for files outside notebooks", () => {
    beforeEach(() => World.clear());
    afterEach(() => {
        vi.mocked(open).mockReset();
        vi.restoreAllMocks();
    });

    it("opens the page of the system for default apps", async () => {
        const { api } = await settings();
        const asked = vi.spyOn(api, "chooseMarkdownApp");
        screen.getByText("Open .md files with Folium, also outside a notebook");

        await press("Choose in Windows...");

        expect(asked).toHaveBeenCalledTimes(1);
    });

    it("says why the page of the system did not open", async () => {
        const { api } = await settings();
        vi.spyOn(api, "chooseMarkdownApp").mockRejectedValue("the page did not open");

        await press("Choose in Windows...");

        await screen.findByText("the page did not open");
    });

    it("says what to do where the system has no such page", async () => {
        await settings({ mac: true });

        screen.getByText("Markdown files");
        screen.getByText("Choose Folium for .md files in the file manager.");
        expect(screen.queryByRole("button", { name: "Choose in Windows..." })).toBeNull();
        screen.getByRole("button", { name: "Add folder..." });
    });

    it("shows the folders that are trusted, each with its full path", async () => {
        await settings({ folders: [SOIL, BEDS] });

        expect(await screen.findByText(SOIL)).toHaveAttribute("title", SOIL);
        screen.getByRole("button", { name: `Remove ${SOIL}` });
        screen.getByRole("button", { name: `Remove ${BEDS}` });
    });

    it("adds the chosen folder and changes no other setting", async () => {
        const { api } = await settings({ folders: [BEDS] });
        const before = await api.getAppSettings();
        choose(SOIL);

        await press("Add folder...");

        await screen.findByText(SOIL);
        expect(open).toHaveBeenCalledWith({ directory: true, multiple: false });
        expect(await api.getAppSettings()).toEqual({
            ...before,
            trusted_folders: [BEDS, SOIL],
        });
    });

    it("keeps a setting that changed while the folder dialog was open", async () => {
        const { api } = await settings();
        vi.mocked(open).mockImplementationOnce(async () => {
            await api.setAppSettings({ ...(await api.getAppSettings()), external_content: true });
            return SOIL;
        });

        await press("Add folder...");

        await screen.findByText(SOIL);
        expect((await api.getAppSettings()).external_content).toBe(true);
    });

    it.each([SOIL, `${SOIL}\\`, "c:/users/SAM/Soil-Logger/"])(
        "keeps a folder once when %s is chosen again",
        async (again) => {
            const { api, stored } = await settings({ folders: [SOIL] });
            const written = vi.spyOn(api, "setAppSettings");
            choose(again);

            await press("Add folder...");

            await waitFor(() => expect(open).toHaveBeenCalled());
            await new Promise((done) => setTimeout(done));
            expect(written).not.toHaveBeenCalled();
            expect(await stored()).toEqual([SOIL]);
        },
    );

    it("tells letter case apart where the system does", async () => {
        const { stored } = await settings({ mac: true, folders: ["/home/sam/beds"] });
        choose("/home/sam/Beds");

        await press("Add folder...");

        await waitFor(async () =>
            expect(await stored()).toEqual(["/home/sam/beds", "/home/sam/Beds"]),
        );
    });

    it("stores nothing when the dialog is closed", async () => {
        const { api } = await settings({ folders: [BEDS] });
        const written = vi.spyOn(api, "setAppSettings");
        choose(null);

        await press("Add folder...");

        await waitFor(() => expect(open).toHaveBeenCalled());
        await new Promise((done) => setTimeout(done));
        expect(written).not.toHaveBeenCalled();
    });

    it("takes one folder away and leaves the rest", async () => {
        const { api } = await settings({ folders: [SOIL, BEDS] });
        const before = await api.getAppSettings();

        await press(`Remove ${SOIL}`);

        await waitFor(() => expect(screen.queryByText(SOIL)).toBeNull());
        screen.getByText(BEDS);
        expect(await api.getAppSettings()).toEqual({ ...before, trusted_folders: [BEDS] });
    });

    it("takes both folders away when the second is removed before the first is done", async () => {
        const { api, stored } = await settings({ folders: [SOIL, BEDS] });
        const later = () => new Promise((done) => setTimeout(done, 20));
        const read = api.getAppSettings.bind(api);
        const write = api.setAppSettings.bind(api);
        vi.spyOn(api, "getAppSettings").mockImplementation(async () => {
            await later();
            return read();
        });
        vi.spyOn(api, "setAppSettings").mockImplementation(async (next) => {
            await later();
            return write(next);
        });

        await press(`Remove ${SOIL}`);
        await press(`Remove ${BEDS}`);

        await waitFor(() => expect(screen.queryByText(BEDS)).toBeNull());
        await waitFor(() => expect(screen.queryByText(SOIL)).toBeNull());
        expect(await stored()).toEqual([]);
    });

    it("is not there on a phone", async () => {
        await settings({ mobile: true, folders: [SOIL] });

        expect(screen.queryByText("Markdown files")).toBeNull();
        expect(screen.queryByText("Trusted folders")).toBeNull();
        expect(screen.queryByText(SOIL)).toBeNull();
    });
});
