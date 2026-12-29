import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { SyncReason } from "../../components/shell/SyncReason";
import { TabState } from "../../components/shell/TabState";
import type { Repo, SyncState, SyncTrouble, TroubleKind } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const NOW = 10 * 86_400_000;

const repo = (id: string, name: string) => ({ id, name }) as Repo;
const RECIPES = repo("r", "Recipes");
const GARDEN = repo("g", "Garden");

const idle = (at_ms: number | null = NOW): SyncState => ({ kind: "Idle", at_ms, local: false });
const alone = (at_ms: number | null = NOW): SyncState => ({ kind: "Idle", at_ms, local: true });
const needs = (part: Partial<{ files: number; versions: number; author: boolean }>): SyncState => ({
    kind: "NeedsYou",
    deletions: part.files
        ? {
              incoming: false,
              count: part.files,
              still_on_disk: 0,
              folders: [],
              rule: null,
          }
        : null,
    conflicts: Array.from({ length: part.versions ?? 0 }, (_, at) => ({
        path: `${at}.md`,
    })) as Extract<SyncState, { kind: "NeedsYou" }>["conflicts"],
    author_missing: part.author ?? false,
});
const token: SyncState = { kind: "Failed", message: "refused", needs_token: true };
const failed: SyncState = { kind: "Failed", message: "no route", needs_token: false };
const offline: SyncState = { kind: "Offline", at_ms: null, unsent: 2 };

const read = (state: SyncState, troubles: Record<string, SyncTrouble> = {}) =>
    SyncReason.of([RECIPES], { r: state }, troubles, NOW);

describe("the reason of the sync line", () => {
    it.each<[string, SyncState, string]>([
        ["versions", needs({ versions: 1 }), "Recipes: 2 versions of a note"],
        ["several notes", needs({ versions: 3 }), "Recipes: 3 notes in 2 versions"],
        ["files to delete", needs({ files: 24 }), "Recipes: delete 24 files?"],
        ["one file", needs({ files: 1 }), "Recipes: delete 1 file?"],
        ["name", needs({ author: true }), "Add your name to sync"],
        ["token", token, "Recipes: token needed"],
        ["failed", failed, "Recipes: sync failed"],
        ["paused", { kind: "Paused", reason: "branch" }, "Recipes: sync is paused"],
        ["offline", offline, "Recipes: offline, 2 changes not sent"],
    ])("says %s", (_, state, text) => {
        expect(read(state)).toMatchObject({ text, repoId: "r", sign: true });
    });

    it.each<[TroubleKind, string]>([
        ["Token", "Recipes: token needed"],
        ["Author", "Add your name to sync"],
        ["Deletions", "Recipes: files to delete"],
        ["Paused", "Recipes: sync is paused"],
        ["Failed", "Recipes: sync failed"],
        ["Tries", "Recipes: sync failed"],
        ["Old", "Recipes: changes wait to be sent"],
    ])("says the %s trouble when the state is silent", (kind, text) => {
        expect(read(idle(), { r: { kind, unsent: 1, reason: "why" } }).text).toBe(text);
    });

    it("says that all is synced, with the oldest sync", () => {
        const both = [GARDEN, RECIPES];
        const states = { g: idle(), r: idle() };
        expect(SyncReason.of(both, states, {}, NOW)).toMatchObject({
            text: "All synced just now",
            repoId: null,
            sign: false,
        });
        const older = { g: idle(), r: idle(NOW - 120_000) };
        expect(SyncReason.of(both, older, {}, NOW).text).toBe("All synced 2 min ago");
    });

    it("says Only on this device when all notebooks are only here", () => {
        const both = [GARDEN, RECIPES];
        const states = { g: alone(), r: alone(null) };
        expect(SyncReason.of(both, states, {}, NOW)).toMatchObject({
            text: "Only on this device",
            sign: false,
        });
    });

    it("leaves a notebook that is only here out of the times", () => {
        const both = [GARDEN, RECIPES];
        const states = { g: alone(NOW - 86_400_000), r: idle(NOW - 120_000) };
        expect(SyncReason.of(both, states, {}, NOW).text).toBe("All synced 2 min ago");
        const waiting = { g: alone(null), r: idle() };
        expect(SyncReason.of(both, waiting, {}, NOW).text).toBe("All synced just now");
    });

    it.each<[string, SyncState, string]>([
        ["a run", { kind: "Running" }, "Syncing"],
        ["no sync yet", idle(null), "Not synced yet"],
        ["sync off", { kind: "Off" }, "Sync is off"],
    ])("says %s", (_, state, text) => {
        expect(read(state)).toMatchObject({ text, sign: false });
    });

    it("shows the worst of three problems and counts the others", () => {
        const all = [repo("o", "Stories"), repo("t", "Paint"), RECIPES];
        const states = { o: offline, t: token, r: needs({ files: 24 }) };
        expect(SyncReason.of(all, states, {}, NOW)).toMatchObject({
            text: "Recipes: delete 24 files? and 2 more",
            repoId: "r",
        });
    });

    it.each<[string, SyncState, SyncState]>([
        ["files before versions", needs({ files: 2 }), needs({ versions: 1 })],
        ["versions before a token", needs({ versions: 1 }), token],
        ["a token before the name", token, needs({ author: true })],
        ["the name before a failure", needs({ author: true }), failed],
        ["a failure before offline", failed, offline],
    ])("orders %s", (_, first, second) => {
        const states = { r: second, g: first };
        expect(SyncReason.of([RECIPES, GARDEN], states, {}, NOW).repoId).toBe("g");
    });

    it.each<[string, SyncState, string]>([
        ["files to delete", needs({ files: 2 }), "Recipes: delete 2 files?"],
        ["versions", needs({ versions: 1 }), "Recipes: 2 versions of a note"],
        ["the name", needs({ author: true }), "Add your name to sync"],
        ["a token", token, "Sync is off on this device"],
        ["a failure", failed, "Sync is off on this device"],
        ["a sync long ago", idle(), "Sync is off on this device"],
    ])("says with all sync off, for %s", (_, state, text) => {
        expect(SyncReason.of([RECIPES], { r: state }, {}, NOW, true).text).toBe(text);
    });

    it("leads to the switch when all sync is off", () => {
        const off = SyncReason.of([RECIPES], { r: idle() }, {}, NOW, true);
        expect(off).toMatchObject({ toSwitch: true, sign: false, line: "off" });
    });

    it.each([
        [1, "Synced, 1 notebook is off"],
        [2, "Synced, 2 notebooks are off"],
    ])("does not say all synced with %i off", (count, text) => {
        const off = [repo("o", "Stories"), repo("p", "Paint")].slice(0, count);
        const states: Record<string, SyncState> = { r: idle() };
        for (const one of off) states[one.id] = { kind: "Off" };
        expect(SyncReason.of([RECIPES, ...off], states, {}, NOW).text).toBe(text);
    });

    it.each<[string, SyncState]>([
        ["a failure", failed],
        ["a pause", { kind: "Paused", reason: "branch" }],
    ])("shows an open question behind %s", (_, state) => {
        const troubles = { r: { kind: "Deletions" as const, unsent: 1, reason: "why" } };
        expect(read(state, troubles).text).toBe("Recipes: files to delete");
    });

    it("does not call a retry that runs a failure", () => {
        const troubles = { r: { kind: "Failed" as const, unsent: 1, reason: "why" } };
        expect(read({ kind: "Running" }, troubles)).toMatchObject({
            text: "Syncing",
            sign: false,
        });
    });

    it("asks for the name one time for all notebooks", () => {
        const states = { r: needs({ author: true }), g: needs({ author: true }) };
        expect(SyncReason.of([RECIPES, GARDEN], states, {}, NOW).text).toBe(
            "Add your name to sync",
        );
    });
});

describe("the sync line", () => {
    let world: World;
    let other: string;

    beforeEach(async () => {
        await World.clear();
        world = new World();
        // With an address, so that its switch stays off.
        world.api.remotes.add("C:/samples/Recipes");
        other = (
            await world.api.addRepo({
                kind: "Open",
                root: "C:/samples/Recipes",
                sync: false,
                make: false,
            })
        ).id;
    });

    const show = async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.repos.select(FakeApi.REPO_ID);
    };
    const target = () => TabState.target(world.services.tabs.activeTab());
    // The row of a notebook has a button with the same words.
    const line = (name: string) =>
        waitFor(() => {
            const found = screen
                .getAllByRole("button", { name })
                .find((button) => button.closest('[role="status"]'));
            expect(found).toBeDefined();
            return found!;
        });

    it("speaks for a hidden notebook and opens the place where it is solved", async () => {
        await show();
        await world.services.shown.toggle(other);
        world.api.setSyncState(other, token);

        await fireEvent.click(await line("Recipes: token needed"));

        await waitFor(() => expect(target()).toEqual({ kind: "sync", repoId: other }));
    });

    it("puts a sign on the row of the notebook, which opens the same place", async () => {
        await show();
        world.api.setSyncState(other, failed);

        const row = await screen.findByRole("group", { name: "Recipes" });
        const signs = () =>
            Array.from(row.querySelectorAll("button")).filter(
                (button) => button.getAttribute("aria-label") === "Recipes: sync failed",
            );
        await waitFor(() => expect(signs()).toHaveLength(1));
        await fireEvent.click(signs()[0]);

        await waitFor(() => expect(target()).toEqual({ kind: "sync", repoId: other }));
    });

    it("opens the sync page of the current notebook when all is well", async () => {
        await world.api.updateRepo(FakeApi.REPO_ID, "Sample notes", {
            ...(await world.api.listRepos())[0].settings,
            sync_on: true,
        });
        await show();
        world.api.setSyncState(FakeApi.REPO_ID, idle(Date.now()));

        // The other notebook has sync off.
        const words = { name: "Synced, 1 notebook is off" };
        await fireEvent.click(await screen.findByRole("button", words));

        await waitFor(() => expect(target()).toEqual({ kind: "sync", repoId: FakeApi.REPO_ID }));
    });

    it("leads to the switch while all sync is off", async () => {
        const app = await world.api.getAppSettings();
        await world.api.setAppSettings({ ...app, sync_paused: true });
        await show();

        await fireEvent.click(await line("Sync is off on this device"));

        const all = await screen.findByRole("switch", { name: "Sync all notebooks" });
        expect(all).not.toBeChecked();
    });

    it("has no words of the old kind", async () => {
        await show();
        world.api.setSyncState(other, needs({ author: true }));

        await line("Add your name to sync");
        expect(document.body).not.toHaveTextContent("Sync needs you");
    });
});

// The test page lays nothing out, so the style of the line is read.
describe("the words of the sync line", () => {
    const style = readFileSync("src/components/look/rows/SyncLine.svelte", "utf8").split(
        "<style>",
    )[1];

    it("are never cut, so a reason such as offline is read in full", () => {
        expect(style).not.toMatch(/nowrap|ellipsis|overflow: hidden/);
        // A fixed height would hide the second line.
        expect(style).not.toMatch(/^\s+height:/m);
    });
});

describe("the reason of notebooks that are only on this device", () => {
    it("marks it, so that the line can offer the setup", () => {
        const both = [GARDEN, RECIPES];
        const states = { g: alone(), r: alone(null) };
        expect(SyncReason.of(both, states, {}, NOW)).toMatchObject({ local: true, line: "off" });
    });

    it.each<[string, SyncState]>([
        ["a notebook with an address", idle()],
        ["a notebook with sync off", { kind: "Off" }],
        ["a problem", failed],
    ])("is not marked beside %s", (_, other) => {
        const states = { g: alone(), r: other };
        expect(SyncReason.of([GARDEN, RECIPES], states, {}, NOW).local).toBeFalsy();
    });
});
