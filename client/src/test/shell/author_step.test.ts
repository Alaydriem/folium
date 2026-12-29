import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import AppShell from "../../components/shell/AppShell.svelte";
import { FakeApi } from "../fake_api";
import { World } from "./world";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@charlesportwoodii/tauri-plugin-curia", () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
}));

const HEADING = "Your name and email address";
const NAME = "Typed Person";
const EMAIL = "typed@example.invalid";

describe("the step for name and email", () => {
    let world: World;

    const start = async (on: World = world) => {
        const shown = render(AppShell, { props: { services: on.services } });
        await waitFor(() => expect(get(on.services.repos.ready)).toBe(true));
        return shown;
    };
    const step = () => screen.queryByRole("heading", { name: HEADING });
    const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    const field = (name: string) => screen.getByLabelText(name);
    const type = (name: string, value: string) =>
        fireEvent.input(field(name), { target: { value } });
    const saved = () => world.api.getAppSettings();
    const unnamed = () => (world.api.identity = { name: null, email: null });
    // Long enough for the step to show, if it were to show.
    const settle = () => new Promise((done) => setTimeout(done, 100));
    const syncOn = async () => {
        const repo = (await world.api.listRepos())[0];
        await world.api.updateRepo(repo.id, repo.name, {
            ...repo.settings,
            sync_on: true,
            sync_branch: "main",
        });
    };
    const empty = () => world.api.removeRepo(FakeApi.REPO_ID);

    beforeEach(async () => {
        await World.clear();
        vi.mocked(warn).mockClear();
        world = new World();
    });

    it("does not stand in front of the first start", async () => {
        unnamed();
        await empty();
        await start();
        await screen.findByRole("heading", { name: "Start your notebook" });
        await settle();
        expect(step()).not.toBeInTheDocument();
    });

    it("is filled from git and saves what is typed there", async () => {
        world.api.identity = { name: "Sample Person", email: null };
        await start();
        const asked = world.services.repos.author.ask();
        await screen.findByRole("heading", { name: HEADING });
        expect(document.body).toHaveTextContent("Git writes them into every change that you sync.");
        await waitFor(() => expect(field("Your name")).toHaveValue("Sample Person"));
        expect(field("Your email address")).toHaveAttribute("inputmode", "email");
        await type("Your name", NAME);
        await type("Your email address", EMAIL);
        await press("Continue");

        await asked;
        expect(await saved()).toMatchObject({ author_name: NAME, author_email: EMAIL });
    });

    it("needs both to continue, and Not now goes on without them", async () => {
        unnamed();
        await start();
        const asked = world.services.repos.author.ask();
        await screen.findByRole("heading", { name: HEADING });
        const next = screen.getByRole("button", { name: "Continue" });
        expect(next).toBeDisabled();
        await type("Your name", NAME);
        expect(next).toBeDisabled();
        await press("Not now");

        await asked;
        expect((await saved()).author_name).toBeNull();
        // Skipped once, so it is not asked again, but the name is still missing.
        expect(await world.services.repos.author.needed()).toBe(false);
        expect(await world.services.repos.author.missing()).toBe(true);
    });

    it("shows once to a person who has a repo with sync and no name", async () => {
        unnamed();
        await syncOn();
        const first = await start();
        await screen.findByRole("heading", { name: HEADING });
        await press("Not now");
        await waitFor(() => expect(step()).not.toBeInTheDocument());
        first.unmount();

        const again = new World();
        again.api.identity = { name: null, email: null };
        const repo = (await again.api.listRepos())[0];
        await again.api.updateRepo(repo.id, repo.name, {
            ...repo.settings,
            sync_on: true,
            sync_branch: "main",
        });
        await start(again);
        await settle();
        expect(step()).not.toBeInTheDocument();
    });

    it("does not ask a person whose git has a name", async () => {
        await syncOn();
        await start();
        await settle();
        expect(step()).not.toBeInTheDocument();
    });

    it("asks when sync is switched on, and then switches it on", async () => {
        unnamed();
        await start();
        expect(step()).not.toBeInTheDocument();
        const change = world.services.repos.change(FakeApi.REPO_ID, { sync_on: true });
        await screen.findByRole("heading", { name: HEADING });
        expect(get(world.services.repos.repos)[0].settings.sync_on).toBe(false);
        await type("Your name", NAME);
        await type("Your email address", EMAIL);
        await press("Continue");

        await change;
        expect(get(world.services.repos.repos)[0].settings.sync_on).toBe(true);
        expect((await saved()).author_email).toBe(EMAIL);
    });

    it("asks after a new notebook is added with the switch on", async () => {
        unnamed();
        await start();
        const adding = world.services.repos.add({ kind: "New", root: "C:/samples/Attic" });
        await screen.findByRole("heading", { name: HEADING });
        await press("Not now");

        const added = await adding;
        expect(added.settings.sync_on).toBe(true);
        expect(get(world.services.repos.current)).toBe(added.id);
    });

    it("syncs a new notebook after the name is saved", async () => {
        unnamed();
        await start();
        const sync = vi.spyOn(world.api, "syncNow").mockRejectedValue("no run");
        const adding = world.services.repos.add({ kind: "New", root: "C:/samples/Attic" });
        await screen.findByRole("heading", { name: HEADING });
        expect(sync).not.toHaveBeenCalled();
        await type("Your name", NAME);
        await type("Your email address", EMAIL);
        await press("Continue");

        const added = await adding;
        await waitFor(() => expect(sync).toHaveBeenCalledWith(added.id));
        expect((await saved()).author_name).toBe(NAME);
    });

    it("asks before a clone that is to sync, and then clones", async () => {
        unnamed();
        const add = vi.spyOn(world.api, "addRepo");
        await start();
        await world.services.tabs.open({ kind: "repos", repoId: "" });
        await fireEvent.click(await screen.findByRole("button", { name: "Clone a notebook" }));
        const form = await screen.findByRole("dialog", { name: "Clone a notebook" });
        await fireEvent.input(within(form).getByLabelText("Address"), {
            target: { value: "https://example.test/garden.git" },
        });
        await fireEvent.click(within(form).getByRole("button", { name: "Clone" }));
        await screen.findByRole("heading", { name: HEADING });
        expect(add).not.toHaveBeenCalled();
        await press("Not now");

        await waitFor(() => expect(add).toHaveBeenCalled());
    });

    it("can be changed in the settings, and reaches no log when the save fails", async () => {
        await start();
        await world.services.tabs.open({ kind: "repos", repoId: "" });
        await fireEvent.change(await screen.findByLabelText("Your name"), {
            target: { value: NAME },
        });
        await fireEvent.change(field("Your email address"), { target: { value: EMAIL } });
        await waitFor(async () =>
            expect(await saved()).toMatchObject({ author_name: NAME, author_email: EMAIL }),
        );

        vi.spyOn(world.api, "setAppSettings").mockRejectedValue(`disk full ${NAME} ${EMAIL}`);
        await fireEvent.change(field("Your name"), { target: { value: `${NAME} Two` } });
        await screen.findByRole("alert");
        const logged = JSON.stringify(vi.mocked(warn).mock.calls);
        expect(logged).not.toContain(NAME);
        expect(logged).not.toContain(EMAIL);
    });
});
