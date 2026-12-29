import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import type { Component } from "svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it } from "vitest";
import PhoneBottom from "../../components/phone/PhoneBottom.svelte";
import PhonePages from "../../components/phone/PhonePages.svelte";
import PhoneInbox from "../../components/phone/PhoneInbox.svelte";
import { PhoneInboxList } from "../../components/phone/PhoneInboxList";
import { PhoneShell } from "../../components/phone/PhoneShell";
import type { TreeEntry } from "../../js/bindings/TreeEntry";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import PageHarness from "./PageHarness.svelte";

describe("phone pages", () => {
    let world: World;
    let phone: PhoneShell;
    const repoId = FakeApi.REPO_ID;

    beforeEach(async () => {
        await World.clear();
        world = new World(true);
        phone = new PhoneShell(world.services);
        await world.services.repos.start();
        await world.services.tree.load(repoId);
    });

    const show = (page: unknown, props: Record<string, unknown> = {}) =>
        render(PageHarness, {
            props: {
                services: world.services,
                phone,
                page: page as Component<Record<string, unknown>>,
                props,
            },
        });
    const place = () => get(phone.state).place;

    it("shows the place under a new idea, and the dock of the files", async () => {
        show(PhonePages);
        expect(screen.getByRole("heading", { name: "Notebooks" })).toBeInTheDocument();

        phone.idea();

        expect(await screen.findByRole("textbox", { name: "Idea" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Notebooks" })).toBeInTheDocument();
    });

    it("goes to the inbox from the dock", async () => {
        show(PhoneBottom, { target: null, editing: false });

        await fireEvent.click(screen.getByRole("button", { name: "Inbox" }));

        expect(place()).toEqual({ view: "inbox" });
    });

    it("shows each idea of the inbox with its first words", async () => {
        await world.api.createIdea(repoId, "Grow the late beans along the fence.");
        await world.services.tree.load(repoId);

        show(PhoneInbox);

        expect(await screen.findByText("Grow the late beans along the fence.")).toBeVisible();
    });
});

describe("phone inbox", () => {
    const now = new Date(2026, 4, 20, 12, 0);
    const entry = (path: string, at: Date): TreeEntry => ({
        path,
        name: path.slice(path.lastIndexOf("/") + 1),
        kind: "Note",
        modified_ms: at.getTime(),
        note_count: 0,
        ignored: false,
    });

    it("groups the notes of the inbox by day, newest first", () => {
        const groups = PhoneInboxList.groups(
            [
                entry("Inbox/old.md", new Date(2026, 3, 2, 9, 0)),
                entry("Inbox/last.md", new Date(2026, 4, 19, 23, 0)),
                entry("Inbox/early.md", new Date(2026, 4, 20, 8, 0)),
                entry("Inbox/late.md", new Date(2026, 4, 20, 9, 0)),
                entry("Beds/other.md", new Date(2026, 4, 20, 9, 0)),
            ],
            "Inbox",
            now,
        );

        expect(groups.map((group) => [group.label, group.entries.map((e) => e.name)])).toEqual([
            ["Today", ["late.md", "early.md"]],
            ["Yesterday", ["last.md"]],
            ["Earlier", ["old.md"]],
        ]);
    });

    it("gives the hour for a new note and the day for an old one", () => {
        expect(PhoneInboxList.time(new Date(2026, 4, 20, 9, 41).getTime(), now)).toBe("09.41");
        expect(PhoneInboxList.time(new Date(2026, 3, 2, 9, 0).getTime(), now)).toBe("2 April");
    });

    it("takes the first words and leaves out a heading that says the title", () => {
        expect(PhoneInboxList.excerpt("# Garlic\n\n- Plant the garlic.\n", "Garlic")).toBe(
            "Plant the garlic.",
        );
        expect(PhoneInboxList.excerpt("Rake [[Beds/North]] and [[Soil|the soil]].", "x")).toBe(
            "Rake North and the soil.",
        );
    });
});
