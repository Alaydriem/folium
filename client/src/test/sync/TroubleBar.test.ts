import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import type { Component } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneShell } from "../../components/phone/PhoneShell";
import AppShell from "../../components/shell/AppShell.svelte";
import SyncTroubles from "../../components/shell/SyncTroubles.svelte";
import { TabState } from "../../components/shell/TabState";
import { TroubleText } from "../../components/shell/TroubleText";
import type { SyncTrouble } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import PageHarness from "../phone/PageHarness.svelte";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;
const REASON = "The server refused the token.";
const refused = (unsent: number): SyncTrouble => ({ kind: "Token", unsent, reason: REASON });

describe("the words of the bar", () => {
    const title = (unsent: number) =>
        TroubleText.of([{ name: "Garden", trouble: refused(unsent) }]).title;

    it("names the repo and the number of changes", () => {
        expect(title(3)).toBe("Garden: 3 changes not sent");
        expect(title(1)).toBe("Garden: 1 change not sent");
        expect(title(0)).toBe("Garden is not syncing");
    });

    it("counts the repos when there are two", () => {
        const both = [
            { name: "Garden", trouble: refused(3) },
            { name: "Work", trouble: refused(1) },
        ];
        expect(TroubleText.of(both)).toEqual({
            title: "2 notebooks are not syncing",
            reason: "Garden, Work",
        });
    });
});

describe("the bar", () => {
    let world: World;

    beforeEach(async () => {
        await World.clear();
        world = new World();
        world.api.changeOnDisk(REPO, "Plan.md", "first words");
    });
    afterEach(() => vi.restoreAllMocks());

    const bar = (name: string | RegExp = /not sent|not syncing/) =>
        screen.queryByRole("button", { name });
    const target = () => TabState.target(world.services.tabs.activeTab());
    const show = async (width = 1280) => {
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
        const view = render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        return view;
    };

    it.each([1280, 390])("shows over a note and with no note, %i pixels wide", async (width) => {
        await show(width);
        expect(bar()).toBeNull();

        world.api.setSyncTrouble(REPO, refused(3));

        await waitFor(() =>
            expect(bar(/^Sample notes: 3 changes not sent.*refused the token/)).toBeVisible(),
        );
        expect(bar()!.closest('[role="status"]')).not.toBeNull();
        await world.services.tabs.open(world.note("Plan.md"));
        await screen.findByText("first words");
        expect(bar()).toBeVisible();
    });

    it("is there from the start and goes away when the trouble ends", async () => {
        world.api.setSyncTrouble(REPO, refused(0));
        await show();
        await waitFor(() => expect(bar(/Sample notes is not syncing/)).toBeVisible());

        world.api.setSyncTrouble(REPO, null);

        await waitFor(() => expect(bar()).toBeNull());
    });

    it("opens the sync page of its repo, also when another repo is open", async () => {
        const other = await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/work",
            sync: false,
            make: false,
        });
        await show();
        await world.services.repos.select(REPO);
        world.api.setSyncTrouble(other.id, refused(2));

        await waitFor(() => expect(bar()).toBeVisible());
        await fireEvent.click(bar()!);

        await waitFor(() => expect(target()).toEqual({ kind: "sync", repoId: other.id }));
    });

    it("opens the list of repos when two have trouble", async () => {
        const other = await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/work",
            sync: false,
            make: false,
        });
        await show();
        world.api.setSyncTrouble(REPO, refused(1));
        world.api.setSyncTrouble(other.id, refused(2));

        await waitFor(() => expect(bar(/2 notebooks are not syncing/)).toBeVisible());
        await fireEvent.click(bar()!);

        await waitFor(() => expect(target()?.kind).toBe("repos"));
    });

    it("forgets the trouble of a repo that was removed", async () => {
        const other = await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/work",
            sync: false,
            make: false,
        });
        await show();
        world.api.setSyncTrouble(other.id, refused(2));
        await waitFor(() => expect(bar()).toBeVisible());

        await world.services.repos.forget(other.id);

        await waitFor(() => expect(bar()).toBeNull());
        expect(get(world.services.repos.troubles)).toEqual({});
    });

    it("waits on a phone until the focus leaves the editor", async () => {
        await show(390);
        await world.services.tabs.open(world.note("Plan.md"));
        const text = (await screen.findByText("first words")).closest(".cm-content")!;
        await fireEvent.focusIn(text);

        world.api.setSyncTrouble(REPO, refused(3));
        await waitFor(() => expect(get(world.services.repos.troubles)[REPO]).toBeDefined());
        await new Promise((done) => setTimeout(done, 0));
        expect(bar()).toBeNull();

        await fireEvent.focusOut(text);
        await waitFor(() => expect(bar()).toBeVisible());
    });

    it("stays while the person types, and only its text changes", async () => {
        await world.services.repos.start();
        const props = (typing: boolean) => ({
            services: world.services,
            phone: new PhoneShell(world.services),
            page: SyncTroubles as unknown as Component<Record<string, unknown>>,
            props: { typing },
        });
        world.api.setSyncTrouble(REPO, refused(3));
        const view = render(PageHarness, { props: props(false) });
        await waitFor(() => expect(bar(/3 changes/)).toBeVisible());

        await view.rerender(props(true));
        world.api.setSyncTrouble(REPO, refused(4));

        await waitFor(() => expect(bar(/4 changes/)).toBeVisible());
    });
});
