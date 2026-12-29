import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import AppShell from "../../components/shell/AppShell.svelte";
import type { AddRepo, ClonePhase, Repo } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { World } from "./world";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const ADDRESS = "https://example.test/garden.git";

describe("a clone that runs", () => {
    let world: World;
    let request: Extract<AddRepo, { kind: "Clone" }>;
    let finish: () => Promise<void>;
    let fail: (reason: string) => void;

    const show = async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.tabs.open({ kind: "repos", repoId: "" });
    };
    const dialog = () => screen.findByRole("dialog", { name: "Clone a notebook" });
    const press = async (name: string) =>
        fireEvent.click(within(await dialog()).getByRole("button", { name }));
    const start = async (token = "") => {
        await fireEvent.click(screen.getByRole("button", { name: "Clone a notebook" }));
        const form = await dialog();
        expect(within(form).getByLabelText("Address")).toHaveAttribute("inputmode", "url");
        await fireEvent.input(within(form).getByLabelText("Address"), {
            target: { value: ADDRESS },
        });
        if (token) {
            await fireEvent.input(within(form).getByLabelText("Access token"), {
                target: { value: token },
            });
        }
        await press("Clone");
        await waitFor(() => expect(request).toBeDefined());
    };
    const tell = (phase: ClonePhase, done: number, total: number, bytes = 0) =>
        world.api.events.emitCloneProgress({
            clone_id: request.clone_id,
            name: "garden",
            phase,
            done,
            total,
            bytes,
        });
    const row = () => screen.queryByRole("button", { name: /^garden/ });

    beforeEach(async () => {
        await World.clear();
        world = new World();
        request = undefined as unknown as typeof request;
        const add = world.api.addRepo.bind(world.api);
        vi.spyOn(world.api, "addRepo").mockImplementation(
            (sent) =>
                new Promise<Repo>((resolve, reject) => {
                    request = sent as typeof request;
                    finish = async () => resolve(await add(sent));
                    fail = reject;
                }),
        );
    });

    it("shows the name, a bar and one line for each phase", async () => {
        await show();
        await start();
        const form = await dialog();
        expect(form).toHaveTextContent("Connecting");
        expect(within(form).getByRole("progressbar")).not.toHaveAttribute("aria-valuenow");

        const now = () => within(form).getByRole("listitem", { current: "step" });

        tell("Receiving", 1240, 9800, 12 * 1024 * 1024);
        await waitFor(() => expect(now()).toHaveTextContent("Receiving"));
        expect(now()).toHaveTextContent("1,240 of 9,800 objects, 12 MB");
        expect(form).toHaveTextContent("garden");
        expect(form).toHaveTextContent("Connected");
        expect(form).toHaveTextContent("Write the files");
        const received = within(form).getByRole("progressbar");
        expect(received).toHaveAttribute("aria-valuenow", "1240");
        expect(received).toHaveAttribute("aria-valuemax", "9800");
        tell("Unpacking", 20, 400);
        await waitFor(() => expect(now()).toHaveTextContent("20 of 400"));
        expect(form).toHaveTextContent("Received");
        tell("Writing", 310, 2617);
        await waitFor(() => expect(now()).toHaveTextContent("310 of 2,617 files"));
        expect(now()).toHaveTextContent("Writing the files");
    });

    it("comes back to what was typed after a cancel, with no failure", async () => {
        const cancel = vi.spyOn(world.api, "cancelClone");
        await show();
        await start("made-up-token");
        await press("Cancel");
        expect(cancel).toHaveBeenCalledWith(request.clone_id);
        fail("the sync was stopped");

        // Long enough for the end of the clone to reach the form, with all that it says.
        await new Promise((done) => setTimeout(done, 100));

        const form = await dialog();
        expect(within(form).getByLabelText("Address")).toHaveValue(ADDRESS);
        expect(within(form).getByLabelText("Access token")).toHaveValue("made-up-token");
        expect(within(form).queryByRole("alert")).not.toBeInTheDocument();
        expect(within(form).queryByRole("progressbar")).not.toBeInTheDocument();
    });

    it("comes back with the address, the token and the message after a failure", async () => {
        await show();
        await start("made-up-token");
        fail("the address did not answer");

        const form = await dialog();
        const failure = await within(form).findByRole("alert");
        expect(failure).toHaveTextContent("did not answer");
        const address = within(form).getByLabelText("Address");
        expect(failure.compareDocumentPosition(address)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(within(form).getByRole("button", { name: "Try again" })).toBeEnabled();
        expect(within(form).getByLabelText("Address")).toHaveValue(ADDRESS);
        expect(within(form).getByLabelText("Access token")).toHaveValue("made-up-token");

        request = undefined as unknown as typeof request;
        await press("Try again");
        await waitFor(() => expect(request?.token).toBe("made-up-token"));
    });

    it("is a page of its own with one title while it runs", async () => {
        await show();
        await start();
        const form = await dialog();

        const titles = within(form).getAllByRole("heading");
        expect(titles.map((title) => title.textContent)).toEqual(["Cloning"]);
        expect(form.closest("[data-scrim]")).toHaveClass("page");
    });

    it("shows the sentence of the failure as it comes", async () => {
        await show();
        await start();
        fail("This repository needs an access token.");

        const failure = await within(await dialog()).findByRole("alert");
        expect(failure.textContent?.trim()).toBe("This repository needs an access token.");
    });

    it("has a switch for sync that is on", async () => {
        await show();
        await fireEvent.click(screen.getByRole("button", { name: "Clone a notebook" }));
        const form = await dialog();
        const sync = within(form).getByRole("switch", { name: "Keep this notebook in sync" });
        expect(sync).toBeChecked();
        expect(sync).toHaveAccessibleDescription(
            "Folium sends and receives every changed file in this notebook.",
        );
        await fireEvent.click(sync);
        await fireEvent.input(within(form).getByLabelText("Address"), {
            target: { value: ADDRESS },
        });
        await press("Clone");
        await waitFor(() => expect(request?.sync).toBe(false));
    });

    it("goes on as a row of the list when the panel is closed", async () => {
        await show();
        await start();
        tell("Receiving", 5, 10);
        await press("Close");
        await waitFor(() => expect(row()).toHaveTextContent("Receiving, 5 of 10"));
        tell("Writing", 1, 4);
        await waitFor(() => expect(row()).toHaveTextContent("Writing, 1 of 4"));

        // A wide window shows the steps beside the list, in the place of the settings.
        await fireEvent.click(row()!);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
        expect(screen.queryByRole("switch", { name: "Sync" })).not.toBeInTheDocument();
        await finish();
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        await waitFor(() => expect(get(world.services.repos.clones.jobs)).toHaveLength(0));
    });

    it("shows the address without its login, and cancels from beside the list", async () => {
        await show();
        await fireEvent.click(screen.getByRole("button", { name: "Clone a notebook" }));
        await fireEvent.input(within(await dialog()).getByLabelText("Address"), {
            target: { value: "https://me:made-up@example.test/garden.git" },
        });
        await press("Clone");
        await waitFor(() => expect(request).toBeDefined());
        expect(await dialog()).toHaveTextContent("https://example.test/garden.git");
        expect(await dialog()).not.toHaveTextContent("made-up");
        tell("Receiving", 5, 10);
        await press("Close");

        await fireEvent.click(row()!);
        await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        const form = await dialog();
        fail("the sync was stopped");

        expect(await within(form).findByLabelText("Address")).toHaveValue(
            "https://me:made-up@example.test/garden.git",
        );
    });

    it("keeps a row for a clone that failed while nobody looked", async () => {
        await show();
        await start("made-up-token");
        tell("Receiving", 5, 10);
        await press("Close");
        fail("the address did not answer");
        await waitFor(() => expect(row()).toHaveTextContent("The clone failed"));

        await fireEvent.click(row()!);
        const form = await dialog();
        expect(within(form).getByRole("alert")).toHaveTextContent("did not answer");
        expect(within(form).getByLabelText("Address")).toHaveValue(ADDRESS);
        expect(within(form).getByLabelText("Access token")).toHaveValue("");
        expect(row()).not.toBeInTheDocument();
    });

    it("shows the row also when it is the first repo", async () => {
        await world.api.removeRepo(FakeApi.REPO_ID);
        render(AppShell, { props: { services: world.services } });
        await screen.findByRole("heading", { name: "Start your notebook" });
        await fireEvent.click(screen.getByRole("button", { name: "Clone" }));
        await fireEvent.input(within(await dialog()).getByLabelText("Address"), {
            target: { value: ADDRESS },
        });
        await press("Clone");
        await waitFor(() => expect(request).toBeDefined());
        tell("Receiving", 5, 10);
        await press("Close");
        await waitFor(() => expect(row()).toHaveTextContent("Receiving, 5 of 10"));
    });
});
