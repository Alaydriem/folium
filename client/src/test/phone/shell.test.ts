import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneShell } from "../../components/phone/PhoneShell";
import { TabState } from "../../components/shell/TabState";
import { World } from "../shell/world";

describe("phone places", () => {
    let world: World;
    let phone: PhoneShell;

    beforeEach(async () => {
        await World.clear();
        world = new World();
        phone = new PhoneShell(world.services);
        phone.start();
    });

    const place = () => get(phone.state).place;

    it("goes from a note back to the note before it, then to the files", async () => {
        await world.services.tabs.open(world.note("a.md"));
        await world.services.tabs.open(world.note("b.md"));

        expect(await phone.back()).toBe(true);
        expect(place()).toEqual({ view: "screen", target: world.note("a.md") });
        expect(await phone.back()).toBe(true);
        expect(place()).toEqual({ view: "files" });
        expect(await phone.back()).toBe(false);
    });

    it("shows a note again that is chosen from the files", async () => {
        await world.services.tabs.open(world.note("a.md"));
        phone.files();
        await world.services.tabs.open(world.note("a.md"));

        expect(place()).toEqual({ view: "screen", target: world.note("a.md") });
    });

    it("shows the sync screen again when its tab is the active one already", async () => {
        const sync = { kind: "sync" as const, repoId: world.note("a.md").repoId };
        await world.services.tabs.reveal(sync);
        phone.files();

        await world.services.tabs.reveal(sync);

        expect(place()).toEqual({ view: "screen", target: sync });
    });

    it("closes a sheet before it leaves a screen", async () => {
        await world.services.tabs.open(world.note("a.md"));
        void world.services.overlays.confirm.ask({ title: "Sure?", body: "", action: "Yes" });

        expect(await phone.back()).toBe(true);

        expect(get(world.services.overlays.store.question)).toBeNull();
        expect(place()).toEqual({ view: "screen", target: world.note("a.md") });
    });

    it("goes back two places when back is pressed twice at once", async () => {
        await world.services.tabs.open(world.note("a.md"));
        await world.services.tabs.open(world.note("b.md"));

        await Promise.all([phone.back(), phone.back()]);
        await world.services.tabs.saved();

        expect(place()).toEqual({ view: "files" });
        expect(await phone.back()).toBe(false);
    });

    const open = () => get(world.services.tabs.state).tabs.map((tab) => TabState.target(tab));

    // The way of a phone: its own platform, and a window that is narrow.
    const onPhone = () => {
        world = new World(true);
        phone = new PhoneShell(world.services);
        phone.start();
        phone.narrow = true;
    };

    it("closes the tabs of the screens that left the way back", async () => {
        onPhone();
        await world.services.tabs.open(world.note("a.md"), { newTab: true });
        await world.services.tabs.open(world.note("b.md"), { newTab: true });
        await phone.settled();
        expect(open()).toEqual([world.note("a.md"), world.note("b.md")]);

        await phone.back();
        await phone.settled();
        expect(open()).toEqual([world.note("a.md")]);
        expect(place()).toEqual({ view: "screen", target: world.note("a.md") });

        await phone.back();
        await phone.settled();
        expect(open()).toEqual([]);
        expect(place()).toEqual({ view: "files" });
    });

    it("saves a screen before it closes its tab, and keeps the tab when that fails", async () => {
        onPhone();
        await world.services.tabs.open(world.note("a.md"), { newTab: true });
        const tabId = get(world.services.tabs.state).activeId!;
        const flush = vi.fn().mockRejectedValue(new Error("disk full"));
        world.services.flushes.register(() => ({ tabId, repoId: "", path: "" }), flush);

        await phone.back();
        await phone.settled();

        expect(flush).toHaveBeenCalled();
        expect(open()).toEqual([world.note("a.md")]);
    });

    it("closes no tab of a PC window that is narrow for a moment", async () => {
        phone.narrow = true;
        await world.services.tabs.open(world.note("a.md"), { newTab: true });
        await phone.back();
        await phone.settled();

        expect(open()).toEqual([world.note("a.md")]);
    });

    it("leaves the tabs of a wider window alone", async () => {
        await world.services.tabs.open(world.note("a.md"), { newTab: true });
        await phone.back();
        await phone.settled();

        expect(open()).toEqual([world.note("a.md")]);
    });

    it("leaves a full screen before it leaves the screen", async () => {
        await world.services.tabs.open(world.note("a.md"));
        const close = vi.fn();
        const gone = phone.over(close);

        expect(await phone.back()).toBe(true);
        expect(close).toHaveBeenCalledTimes(1);
        expect(place()).toEqual({ view: "screen", target: world.note("a.md") });

        gone();
        await phone.back();
        expect(place()).toEqual({ view: "files" });
    });

    it("goes from a note in a folder back to the folder, then to the files", async () => {
        const repoId = world.note("a.md").repoId;
        phone.folder(repoId, "Beds");
        await world.services.tabs.open(world.note("Beds/a.md"));

        await phone.back();
        expect(place()).toEqual({ view: "folder", repoId, path: "Beds" });
        await phone.back();
        expect(place()).toEqual({ view: "files" });
    });

    it("keeps the place under an idea", () => {
        phone.inbox();
        phone.idea();

        expect(get(phone.state).under).toEqual({ view: "inbox" });
    });

    it("says that something lies over the first place, and back closes it", async () => {
        const close = vi.fn();
        phone.over(close);
        expect(get(phone.state).covered).toBe(true);

        expect(await phone.back()).toBe(true);

        expect(close).toHaveBeenCalledTimes(1);
        expect(get(phone.state).covered).toBe(false);
    });
});
