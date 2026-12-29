import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneShell } from "../../components/phone/PhoneShell";
import type { NoteVersion, NoteVersions } from "../../js/bindings";
import { AppStore } from "../../js/app/services/AppStore";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import Harness from "./Harness.svelte";

const REPO = FakeApi.REPO_ID;
const PATH = "Garden/Herbs.md";

const version = (id: string, over: Partial<NoteVersion> = {}): NoteVersion => ({
    id,
    path: PATH,
    at_ms: 1_700_000_000_000,
    device: "Phone",
    lines: 2,
    first: false,
    since: null,
    ...over,
});

describe("the History page", () => {
    let world: World;
    let width: number;

    const empty: NoteVersions = { versions: [], more: false, cut: false, unkept: null };

    beforeEach(async () => {
        await World.clear();
        vi.restoreAllMocks();
        width = 1000;
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
        world = new World();
        world.api.changeOnDisk(REPO, PATH, "Water the mint at dusk.\n");
    });

    async function show(phone?: PhoneShell) {
        await world.services.repos.load();
        return render(Harness, { props: { services: world.services, path: PATH, phone } });
    }

    async function syncOn(): Promise<void> {
        const [repo] = await world.api.listRepos();
        await world.api.updateRepo(REPO, repo.name, { ...repo.settings, sync_on: true });
    }

    const rows = () =>
        within(screen.getByRole("list", { name: "Versions" })).getAllByRole("button");
    const marks = (tag: "ins" | "del") =>
        [...document.querySelectorAll(tag)].map((part) => part.textContent).join("|");
    const text = () => document.querySelector(".cm-content")!.textContent;
    const bring = () => screen.queryByRole("button", { name: "Bring back this version" });

    it("shows the list with the newest version chosen, and its marks", async () => {
        await show();

        await waitFor(() => expect(marks("ins")).toBe("at dusk"));
        expect(marks("del")).toBe("daily");
        expect(screen.getByRole("heading", { name: "History" })).toBeVisible();
        expect(rows()).toHaveLength(2);
        expect(rows()[0]).toHaveTextContent("Phone, as it is now");
        expect(rows()[0]).toHaveAttribute("aria-current", "true");
        expect(rows()[1]).toHaveTextContent("PC, first version");
        expect(bring()).toBeNull();
        expect(document.querySelector(".cm-content")).toHaveAttribute("contenteditable", "false");
        expect(screen.getByText("Added")).toBeVisible();
        expect(screen.getByText("Removed")).toBeVisible();
        expect(
            screen.getByText("Bringing back a version makes a new one. Nothing is lost."),
        ).toBeVisible();
    });

    it("shows the version that is chosen", async () => {
        const read = vi.spyOn(world.api, "noteVersion");
        await show();
        await waitFor(() => expect(marks("ins")).toBe("at dusk"));
        world.api.noteVersionText = { parts: [{ change: "Same", text: "Water the mint.\n" }] };

        await fireEvent.click(rows()[1]);

        await waitFor(() => expect(text()).toBe("Water the mint."));
        expect(read).toHaveBeenLastCalledWith(REPO, PATH, "1f0c2a9", null);
        expect(rows()[1]).toHaveAttribute("aria-current", "true");
        expect(screen.getByText("This is the first version.")).toBeVisible();
        expect(screen.queryByText("Added")).toBeNull();
        expect(bring()).toBeVisible();
    });

    it("says of another version what its marks show", async () => {
        world.api.noteVersionList = {
            ...empty,
            versions: [version("b2"), version("a1", { lines: 1 })],
        };
        await show();
        await waitFor(() => expect(rows()).toHaveLength(2));

        await fireEvent.click(rows()[1]);

        expect(
            await screen.findByText("The marks show what changed in this version."),
        ).toBeVisible();
        expect(rows()[1]).toHaveTextContent("Phone, 1 line changed");
    });

    it("shows a mark of Markdown that changed, and hides the others", async () => {
        world.api.noteVersionText = {
            parts: [
                { change: "Same", text: "The " },
                { change: "Added", text: "**" },
                { change: "Same", text: "old" },
                { change: "Added", text: "**" },
                { change: "Same", text: " and *green* sage.\r\n" },
            ],
        };

        await show();

        await waitFor(() => expect(marks("ins")).toBe("**|**"));
        expect(text()).toBe("The **old** and green sage.");
    });

    it("sets the added words apart from the removed words before them", async () => {
        world.api.noteVersionText = {
            parts: [
                { change: "Removed", text: "all evening" },
                { change: "Added", text: "until midnight" },
                { change: "Same", text: ".\nThe " },
                { change: "Removed", text: "old " },
                { change: "Added", text: "new" },
                { change: "Same", text: " tap.\n" },
                { change: "Removed", text: "Rest.\n" },
                { change: "Added", text: "Sleep.\n" },
                { change: "Added", text: "Wake." },
            ],
        };

        await show();

        await waitFor(() => expect(marks("ins")).toContain("until midnight"));
        const apart = [...document.querySelectorAll(".cm-version-gap")];
        expect(apart.map((one) => one.textContent)).toEqual(["u"]);
        expect(text()).toContain("all eveninguntil midnight.");
    });

    it("keeps pictures and pages as their text", async () => {
        world.api.noteVersionText = {
            parts: [
                { change: "Same", text: "![[beds.png]]\n![a](plan.html)\n" },
                { change: "Same", text: "[[beds.png]]\n[[plan.html]]\nSee [[Soil]].\n" },
                { change: "Added", text: "[[shed.png]]\n[[map.html]]\n" },
            ],
        };

        await show();

        await waitFor(() => expect(text()).toContain("![[beds.png]]"));
        expect(text()).toContain("![a](plan.html)");
        for (const line of ["[[beds.png]]", "[[plan.html]]", "[[shed.png]]", "[[map.html]]"]) {
            expect(text()).toContain(line);
        }
        expect(marks("ins")).toContain("[[shed.png]]");
        // The class that shrinks the source of an embed to nothing.
        expect(document.querySelector(".cm-embed-source")).toBeNull();
        expect(document.querySelector(".cm-link")).toHaveTextContent("Soil");
        expect(
            document.querySelector(".cm-content img:not(.cm-widgetBuffer), .cm-content iframe"),
        ).toBeNull();
    });

    it("brings a version back, opens the note, and undoes it", async () => {
        const said = vi.spyOn(world.services.overlays.toast, "show");
        await world.services.tabs.open(world.note(PATH));
        await world.services.tabs.open({ kind: "versions", repoId: REPO, path: PATH });
        await show();
        await waitFor(() => expect(rows()).toHaveLength(2));
        await fireEvent.click(rows()[1]);

        await fireEvent.click(bring()!);

        await waitFor(() => expect(said).toHaveBeenCalled());
        expect(said.mock.calls[0][0]).toMatch(/^The version of .+ is back\.$/);
        const tab = world.services.tabs.activeTab()!;
        expect(tab.history[tab.index]).toEqual(world.note(PATH));
        expect(tab.index).toBe(0);
        expect((await world.api.openDocument(REPO, PATH)).text).toBe("Water the mint daily.\n");

        said.mock.calls[0][1]!.run();

        await waitFor(async () =>
            expect((await world.api.openDocument(REPO, PATH)).text).toBe(
                "Water the mint at dusk.\n",
            ),
        );
    });

    it("does not leave History on the way back from the note on a phone", async () => {
        width = 390;
        const phone = new PhoneShell(world.services);
        phone.narrow = true;
        phone.start();
        await world.services.tabs.open(world.note(PATH));
        await world.services.tabs.open({ kind: "versions", repoId: REPO, path: PATH });
        await show(phone);
        await waitFor(() => expect(rows()).toHaveLength(2));
        await fireEvent.click(rows()[1]);
        await waitFor(() => expect(bring()).toBeVisible());

        await fireEvent.click(bring()!);
        await waitFor(() =>
            expect(get(phone.state).place).toEqual({ view: "screen", target: world.note(PATH) }),
        );
        await phone.back();

        expect(get(phone.state).place).toEqual({ view: "files" });
        phone.stop();
    });

    it("has the note open in its tab after Bring back on a phone", async () => {
        width = 390;
        world = new World(true);
        world.api.changeOnDisk(REPO, PATH, "Water the mint at dusk.\n");
        // A phone takes a while to write the tabs, and a write can be under way at any time.
        let written!: () => void;
        const writing = new Promise<void>((done) => (written = done));
        vi.spyOn(await AppStore.load(), "save").mockImplementation(() => writing);
        const phone = new PhoneShell(world.services);
        phone.start();
        phone.narrow = true;
        await world.services.tabs.open(world.note(PATH));
        await world.services.tabs.open({ kind: "versions", repoId: REPO, path: PATH });
        await show(phone);
        await waitFor(() => expect(rows()).toHaveLength(2));
        await fireEvent.click(rows()[1]);
        await waitFor(() => expect(bring()).toBeVisible());
        const said = vi.spyOn(world.services.overlays.toast, "show");
        // The write ends while the History page is saved on its way out.
        const flushes = world.services.flushes;
        const flush = flushes.flushTab.bind(flushes);
        vi.spyOn(flushes, "flushTab").mockImplementation(async (tabId) => {
            written();
            await new Promise((done) => setTimeout(done, 20));
            return flush(tabId);
        });

        await fireEvent.click(bring()!);
        await waitFor(() => expect(said).toHaveBeenCalled());
        await phone.settled();
        await world.services.tabs.saved();

        const tabs = get(world.services.tabs.state).tabs;
        expect(tabs.map((tab) => tab.history[tab.index])).toEqual([world.note(PATH)]);
        expect(world.services.tabs.activeTab()?.id).toBe(tabs[0].id);
        expect(get(phone.state).place).toEqual({ view: "screen", target: world.note(PATH) });
        phone.stop();
    });

    it("leads back to the note from the close button", async () => {
        await world.services.tabs.open(world.note(PATH));
        await world.services.tabs.open({ kind: "versions", repoId: REPO, path: PATH });
        await show();

        await fireEvent.click(screen.getByRole("button", { name: "Close" }));

        await waitFor(() => expect(world.services.tabs.activeTab()!.index).toBe(0));
    });

    it("is the list and then the version when there is no room beside", async () => {
        width = 899;
        await show();
        await waitFor(() => expect(rows()).toHaveLength(2));
        expect(document.querySelector(".cm-content")).toBeNull();
        expect(screen.getByText("Newest first")).toBeVisible();
        expect(screen.getByRole("heading", { name: "Herbs" })).toBeVisible();

        await fireEvent.click(rows()[1]);

        await waitFor(() => expect(text()).toContain("Water the mint"));
        expect(screen.queryByRole("list", { name: "Versions" })).toBeNull();
        expect(screen.getByText(/^Saved on PC\./)).toBeVisible();
        expect(bring()).toBeVisible();

        await fireEvent.click(screen.getByRole("button", { name: "Back" }));

        expect(rows()).toHaveLength(2);
        expect(document.querySelector(".cm-content")).toBeNull();
    });

    it("stays on the version when its session gets a newer one", async () => {
        width = 390;
        const older = version("a1");
        world.api.noteVersionList = { ...empty, versions: [version("b2"), older] };
        await show();
        await waitFor(() => expect(rows()).toHaveLength(2));
        await fireEvent.click(rows()[1]);
        await waitFor(() => expect(bring()).toBeVisible());
        world.api.noteVersionText = { parts: [{ change: "Same", text: "Water the rue.\n" }] };
        world.api.noteVersionList = {
            ...empty,
            versions: [version("b2"), version("c3", { since: { id: "a1", path: PATH } })],
        };

        world.api.changeOnDisk(REPO, PATH, "Water the rue.\n");

        await waitFor(() => expect(text()).toBe("Water the rue."));
        expect(screen.queryByRole("list", { name: "Versions" })).toBeNull();
    });

    it("goes back to the list with the Back of the phone", async () => {
        width = 390;
        const phone = new PhoneShell(world.services);
        phone.narrow = true;
        await show(phone);
        await waitFor(() => expect(rows()).toHaveLength(2));
        await fireEvent.click(rows()[1]);
        await waitFor(() => expect(text()).toContain("Water"));

        await phone.back();

        await waitFor(() => expect(rows()).toHaveLength(2));
        expect(document.querySelector(".cm-content")).toBeNull();
    });

    it("says why there are no versions", async () => {
        world.api.noteVersionList = empty;
        await syncOn();
        await world.api.setRepoAddress(REPO, "https://example.test/garden.git");

        await show();

        expect(await screen.findByText("Folium keeps one with each sync.")).toBeVisible();
        expect(screen.getByRole("heading", { name: "No versions yet." })).toBeVisible();
    });

    it("says so for a notebook that is only on this device", async () => {
        world.api.noteVersionList = empty;
        await syncOn();

        await show();

        expect(await screen.findByText("Folium keeps one after each change.")).toBeVisible();
        expect(screen.queryByText(/Synced/)).toBeNull();
    });

    it("turns the switch on for a notebook that keeps none", async () => {
        world.api.noteVersionList = empty;
        await show();
        expect(await screen.findByText("This notebook keeps no versions.")).toBeVisible();

        await fireEvent.click(screen.getByRole("button", { name: "Keep versions" }));

        await waitFor(async () =>
            expect((await world.api.listRepos())[0].settings.sync_on).toBe(true),
        );
        expect(await screen.findByText("Folium keeps one after each change.")).toBeVisible();
    });

    it("leads to the switch of all sync when that is off", async () => {
        world.api.noteVersionList = empty;
        await syncOn();
        const app = await world.api.getAppSettings();
        await world.api.setAppSettings({ ...app, sync_paused: true });
        const open = vi.spyOn(world.services, "openSettings");
        await show();

        await fireEvent.click(
            await screen.findByRole("button", { name: "Sync of all notebooks is off" }),
        );

        expect(open).toHaveBeenCalledWith(null, "sync");
    });

    it("says when older versions are not here", async () => {
        world.api.noteVersionList = { ...empty, versions: [version("b2")], cut: true };

        await show();

        expect(await screen.findByText("Older versions are not on this device.")).toBeVisible();
    });

    it("shows 100 versions and then more", async () => {
        world.api.noteVersionList = {
            ...empty,
            versions: Array.from({ length: 101 }, (_, at) => version(`v${at}`)),
        };
        await show();
        await waitFor(() => expect(rows()).toHaveLength(100));

        await fireEvent.click(screen.getByRole("button", { name: "Show more" }));

        await waitFor(() => expect(rows()).toHaveLength(101));
        expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    });

    it("says when the list was not read, and tries again", async () => {
        vi.spyOn(world.api, "noteVersions").mockRejectedValueOnce(new Error("no"));
        await show();
        expect(await screen.findByRole("alert")).toHaveTextContent("Could not read the history.");

        await fireEvent.click(screen.getByRole("button", { name: "Try again" }));

        await waitFor(() => expect(rows()).toHaveLength(2));
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("says when a version was not read, and tries again", async () => {
        vi.spyOn(world.api, "noteVersion").mockRejectedValueOnce(new Error("no"));
        await show();
        expect(await screen.findByRole("alert")).toHaveTextContent("Could not read this version.");

        await fireEvent.click(screen.getByRole("button", { name: "Try again" }));

        await waitFor(() => expect(marks("ins")).toBe("at dusk"));
    });
});
