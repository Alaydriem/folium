import { render, screen, waitFor, within } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import { HistoryChangeManager } from "../../js/app/HistoryChangeManager";
import type { ToastAction } from "../../js/app/overlay/Toast";
import type { HistoryChange, HistoryEntry, HistoryFile, VersionPlace } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import { invokeCalls, mockInvoke } from "../tauri";

const REPO = FakeApi.REPO_ID;
const PLAN = "Beds/Water plan.md";
const CHART = "Seasons/Rain chart.html";
const PICTURE = "data:image/jpeg;base64,AAAA";

const at = (daysAgo: number, hour: number, minute: number) => {
    const day = new Date();
    day.setDate(day.getDate() - daysAgo);
    day.setHours(hour, minute, 0, 0);
    return day.getTime();
};

const file = (
    path: string,
    change: HistoryFile["change"] = "Modified",
    lines: number | null = null,
    from: string | null = null,
): HistoryFile => ({ path, change, lines, from });

const HISTORY: HistoryEntry[] = [
    {
        id: "e2",
        at_ms: at(0, 6, 52),
        device: "This PC",
        message: "Update from This PC",
        files: [
            file(PLAN, "Modified", 4),
            file(CHART),
            file("Clippings/Seed swap.md", "Added"),
            file("Plants/Tomato.md", "Modified", 1),
            file("Plants/Basil.md"),
            file("Seasons/Frost chart.html", "Added"),
            file("Plants/Leaf.png"),
            file("Tools/water.py"),
            file("Plants/Pepper.md", "Deleted"),
            file("Beds/Long bed.md", "Renamed", 0, "Beds/Old bed.md"),
            file("Seasons/Sun chart.html", "Renamed", 0, "Seasons/Old chart.html"),
            file("Seasons/Wind chart.html", "Renamed", null, "Seasons/Gale chart.html"),
        ],
    },
    { id: "e1", at_ms: at(1, 21, 40), device: "Phone", message: "Earlier", files: [] },
];

const changeOf = (path: string, over: Partial<HistoryChange> = {}): HistoryChange => ({
    before: { id: "e1", path },
    after: { id: "e2", path },
    text: path.endsWith(".md")
        ? {
              parts: [
                  { change: "Removed", text: "Water weekly." },
                  { change: "Added", text: "Water daily." },
                  { change: "Same", text: "\n" },
              ],
          }
        : null,
    present: true,
    ...over,
});

describe("a change of a sync", () => {
    let world: World;
    let width: number;
    let answers: Record<string, Partial<HistoryChange>>;

    beforeEach(async () => {
        await World.clear();
        vi.restoreAllMocks();
        width = 1200;
        answers = {};
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
        mockInvoke({
            past_page: () => ({
                url: "about:blank",
                external: false,
                restart: false,
                ask: false,
            }),
        });
        world = new World();
        prepare(world);
    });

    function prepare({ api }: World): void {
        vi.spyOn(api, "syncHistory").mockResolvedValue(HISTORY);
        vi.spyOn(api, "historyChange").mockImplementation(async (_repo, _entry, path) =>
            changeOf(path, answers[path]),
        );
        vi.spyOn(api, "pastPicture").mockResolvedValue(PICTURE);
    }

    async function show(): Promise<void> {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        await world.services.tabs.open({ kind: "history", repoId: REPO }, { newTab: true });
        await screen.findByText(/Update from This PC/);
    }

    async function showPhone(): Promise<void> {
        width = 420;
        world = new World(true);
        prepare(world);
        await show();
    }

    const row = (name: string) => screen.findByRole("button", { name: new RegExp(`^${name}`) });
    const button = (name: string) => screen.queryByRole("button", { name });
    const press = async (name: string) =>
        userEvent.click(await screen.findByRole("button", { name }));
    // The tab bar of a PC has a back arrow of its own.
    const arrow = () =>
        userEvent.click(
            within(document.querySelector<HTMLElement>(".change-screen")!).getByRole("button", {
                name: "Back",
            }),
        );
    const openRow = async (name: string) => userEvent.click(await row(name));
    const marks = (tag: "ins" | "del") =>
        [...document.querySelectorAll(tag)].map((part) => part.textContent).join("|");
    const shown = () => TabState.target(world.services.tabs.activeTab());
    const history = () => screen.queryByRole("heading", { name: "Sync history" });

    it("gives each changed note and page a row that opens, and says what happened", async () => {
        await show();
        await press("Show more files");

        expect(await row("Water plan")).toHaveTextContent("Water plan Beds 4 lines changed");
        expect(await row("Rain chart")).toHaveTextContent("Rain chart Seasons Page changed");
        expect(await row("Seed swap")).toHaveTextContent("New note");
        expect(await row("Tomato")).toHaveTextContent("1 line changed");
        expect(await row("Basil")).toHaveTextContent(/Plants\s*Changed$/);
        expect(await row("Frost chart")).toHaveTextContent("New page");
        expect(await row("Long bed")).toHaveTextContent("Renamed");
        // A picture, code and a deleted file keep their button.
        expect(screen.getAllByRole("button", { name: "Restore this version" })).toHaveLength(2);
        expect(screen.getByRole("button", { name: "Bring back" })).toBeVisible();
        for (const name of ["Plants/Leaf.png", "Tools/water.py", "Plants/Pepper.md"]) {
            expect(screen.getByTitle(name).querySelectorAll("button")).toHaveLength(1);
        }
        expect(screen.queryByRole("button", { name: /^(Leaf|water|Pepper)/ })).toBeNull();
    });

    it("says the time of a sync in the words of the change page", async () => {
        await show();

        expect(screen.getByText(/Today 06:52, This PC/)).toBeVisible();
        expect(screen.getByText(/Yesterday 21:40, Phone/)).toBeVisible();
    });

    it("opens a row with the keys, in the same tab", async () => {
        await show();
        const tabs = get(world.services.tabs.state).tabs.length;

        (await row("Water plan")).focus();
        await userEvent.keyboard("{Enter}");

        await waitFor(() => expect(marks("ins")).toBe("Water daily."));
        expect(shown()).toEqual({ kind: "change", repoId: REPO, path: PLAN, entry: "e2" });
        expect(get(world.services.tabs.state).tabs).toHaveLength(tabs);
        expect(screen.getByRole("tab", { name: "Sync history" })).toBeInTheDocument();
    });

    it("shows the words of a note, and brings the old text back and undoes it", async () => {
        const bring = vi.spyOn(world.api, "bringBackVersion").mockResolvedValue({ trash_id: "t1" });
        const undo = vi.spyOn(world.api, "undoBringBack").mockResolvedValue(true);
        await show();

        await openRow("Water plan");

        await waitFor(() => expect(marks("del")).toBe("Water weekly."));
        expect(await screen.findByText("Today 06:52, This PC")).toBeVisible();
        expect(button("Open note")).toBeVisible();

        await press("Bring back the old text");

        expect(bring).toHaveBeenCalledWith(REPO, PLAN, "e1", PLAN);
        expect(await screen.findByText("The version of yesterday 21:40 is back.")).toBeVisible();

        await press("Undo");

        await waitFor(() => expect(undo).toHaveBeenCalledWith(REPO, PLAN, "e1", PLAN, "t1"));
        expect(shown()?.kind).toBe("change");
        expect(marks("ins")).toBe("Water daily.");
    });

    it("says that a note changed since, when the Undo is refused", async () => {
        vi.spyOn(world.api, "bringBackVersion").mockResolvedValue({ trash_id: "t1" });
        vi.spyOn(world.api, "undoBringBack").mockResolvedValue(false);
        await show();
        await openRow("Water plan");
        await press("Bring back the old text");

        await press("Undo");

        expect(
            await screen.findByText("The note changed since, so it stays as it is."),
        ).toBeVisible();
    });

    it("calls a .markdown file a note too, when the Undo is refused", async () => {
        const path = "Beds/Beans.markdown";
        vi.spyOn(world.api, "bringBackVersion").mockResolvedValue({ trash_id: "t1" });
        vi.spyOn(world.api, "undoBringBack").mockResolvedValue(false);
        const said: string[] = [];
        let undo: ToastAction | undefined;
        const manager = new HistoryChangeManager(
            world.api,
            world.api.events,
            REPO,
            path,
            "e2",
            async () => {},
            (message, action) => {
                said.push(message);
                undo ??= action;
            },
        );
        await manager.load();
        await manager.bringBack();

        undo!.run();

        await waitFor(() =>
            expect(said).toContain("The note changed since, so it stays as it is."),
        );
    });

    it("brings nothing back when the open note cannot be saved", async () => {
        const bring = vi.spyOn(world.api, "bringBackVersion");
        await show();
        await openRow("Water plan");
        await waitFor(() => expect(marks("ins")).toBe("Water daily."));
        world.services.flushes.register(
            () => ({ tabId: "another", repoId: REPO, path: PLAN }),
            async () => {
                throw new Error("the disk is full");
            },
        );

        await press("Bring back the old text");

        expect(
            await screen.findByText("Could not save the note, so nothing was brought back."),
        ).toBeVisible();
        expect(bring).not.toHaveBeenCalled();
    });

    it("offers no old text beside a change that could not be read again", async () => {
        await show();
        await openRow("Water plan");
        await waitFor(() => expect(button("Bring back the old text")).toBeVisible());
        vi.mocked(world.api.historyChange).mockRejectedValueOnce("gone");

        world.api.events.emitRepoChanged({ repo_id: REPO, paths: [PLAN], source: "Outside" });

        expect(await screen.findByText("Could not read this change.")).toBeVisible();
        expect(button("Bring back the old text")).toBeNull();
    });

    it("offers no old text for a new note, and no open button for a file that is gone", async () => {
        answers["Clippings/Seed swap.md"] = { before: null, present: false };
        await show();

        await openRow("Seed swap");

        await waitFor(() => expect(marks("ins")).toBe("Water daily."));
        expect(button("Bring back the old text")).toBeNull();
        expect(button("Open note")).toBeNull();
    });

    it("says that only the name changed, with nothing to bring back", async () => {
        answers["Beds/Long bed.md"] = {
            before: { id: "e1", path: "Beds/Old bed.md" },
            text: { parts: [{ change: "Same", text: "Beans.\n" }] },
        };
        await show();
        await press("Show more files");

        await openRow("Long bed");

        expect(await screen.findByText("Only the name changed.")).toBeVisible();
        expect(button("Bring back the old text")).toBeNull();
        expect(button("Open note")).toBeVisible();
    });

    it("says for a page too that only the name changed", async () => {
        answers["Seasons/Sun chart.html"] = {
            before: { id: "e1", path: "Seasons/Old chart.html" },
        };
        await show();
        await press("Show more files");
        expect(await row("Sun chart")).toHaveTextContent("Renamed");

        await openRow("Sun chart");

        expect(await screen.findByText("Only the name changed.")).toBeVisible();
        expect(button("Bring back the old page")).toBeNull();
        expect(button("After")).toBeNull();
        expect(button("Open page")).toBeVisible();
        expect(world.api.pastPicture).not.toHaveBeenCalled();
    });

    it("shows a page that got a new name and new content as changed", async () => {
        answers["Seasons/Wind chart.html"] = {
            before: { id: "e1", path: "Seasons/Gale chart.html" },
        };
        await show();
        await press("Show more files");
        expect(await row("Wind chart")).toHaveTextContent("Page changed");

        await openRow("Wind chart");

        expect(await screen.findByRole("button", { name: "Before" })).toBeVisible();
        expect(button("Bring back the old page")).toBeVisible();
        expect(screen.queryByText("Only the name changed.")).toBeNull();
    });

    it("shows both pictures of a page, and a picture opens that version", async () => {
        const picture = vi.mocked(world.api.pastPicture);
        await show();

        await openRow("Rain chart");

        expect(
            await screen.findByText("Press a picture to open that page and try it."),
        ).toBeVisible();
        const before = screen.getByRole("button", { name: "Before" });
        await waitFor(() => expect(before.querySelector("img")).toHaveAttribute("src", PICTURE));
        expect(screen.getByRole("button", { name: "After" })).toBeVisible();
        expect(picture.mock.calls).toEqual([
            [REPO, { id: "e1", path: CHART }],
            [REPO, { id: "e2", path: CHART }],
        ]);
        expect(button("Open page")).toBeVisible();
        expect(button("Bring back the old page")).toBeVisible();

        await userEvent.click(before);

        expect(await screen.findByTitle("Rain chart.html")).toBeInTheDocument();
        expect(screen.getByText("Before, Today 06:52, This PC")).toBeVisible();
        expect(invokeCalls()).toEqual([
            { cmd: "past_page", args: { repo_id: REPO, place: { id: "e1", path: CHART } } },
        ]);

        await arrow();
        expect(await screen.findByRole("button", { name: "After" })).toBeVisible();

        await arrow();
        await waitFor(() => expect(history()).toBeInTheDocument());
        // The way went back in the tab, so forward leads on again.
        expect(world.services.tabs.activeTab()?.index).toBe(0);
    });

    it("shows only the picture after for a new page", async () => {
        answers["Seasons/Frost chart.html"] = { before: null };
        await show();
        await press("Show more files");

        await openRow("Frost chart");

        expect(await screen.findByRole("button", { name: "After" })).toBeVisible();
        expect(button("Before")).toBeNull();
        expect(button("Bring back the old page")).toBeNull();
    });

    it("says so when there is no picture, and still opens the version", async () => {
        vi.mocked(world.api.pastPicture).mockResolvedValue(null);
        await show();

        await openRow("Rain chart");

        await waitFor(() =>
            expect(screen.getAllByText("No picture. Open the page to see it.")).toHaveLength(2),
        );
        for (const name of ["Before", "After"]) {
            expect(screen.getByRole("button", { name })).toHaveAccessibleDescription(
                "No picture. Open the page to see it.",
            );
        }
        await press("After");
        expect(await screen.findByTitle("Rain chart.html")).toBeInTheDocument();
        expect(shown()).toMatchObject({ kind: "change", side: "after" });
    });

    it("keeps the bring back button for a page that is gone now", async () => {
        answers[CHART] = { present: false };
        await show();

        await openRow("Rain chart");

        expect(
            await screen.findByRole("button", { name: "Bring back the old page" }),
        ).toBeVisible();
        expect(button("Open page")).toBeNull();
    });

    it("says that it could not read the change, and tries again", async () => {
        const read = vi.mocked(world.api.historyChange);
        read.mockRejectedValueOnce("This change of the file was not found.");
        await show();

        await openRow("Water plan");

        expect(await screen.findByText("Could not read this change.")).toBeVisible();
        await press("Try again");
        await waitFor(() => expect(marks("ins")).toBe("Water daily."));
    });

    it("comes back to the same place of the history, with its files still shown", async () => {
        await show();
        await press("Show more files");
        const scroller = () => document.querySelector<HTMLElement>(".history")!;
        scroller().scrollTop = 240;
        scroller().dispatchEvent(new Event("scroll"));

        await openRow("Water plan");
        await waitFor(() => expect(marks("ins")).toBe("Water daily."));
        await arrow();

        expect(await row("Frost chart")).toBeVisible();
        await waitFor(() => expect(scroller().scrollTop).toBe(240));
    });

    it("keeps the path of the sync when the file gets another name", async () => {
        await show();
        await openRow("Water plan");

        await world.services.tabs.rename(REPO, PLAN, "Beds/Water.md");

        expect(shown()).toMatchObject({ kind: "change", path: PLAN });
    });

    it("opens a tab at a version again after a restart, and asks only once it shows", async () => {
        const version = { kind: "change", repoId: REPO, path: CHART, entry: "e2" } as const;
        await world.services.tabs.open({ ...version, side: "after" });
        await world.services.tabs.open(world.note("a.md"), { newTab: true });
        await world.services.tabs.saved();
        world = new World(false, false, true, world.api);
        const read = vi.mocked(world.api.historyChange);
        read.mockClear();

        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.tabs.state).tabs).toHaveLength(2));
        expect(read).not.toHaveBeenCalled();
        await world.services.tabs.select(get(world.services.tabs.state).tabs[0].id);

        expect(await screen.findByTitle("Rain chart.html")).toBeInTheDocument();
        expect(screen.getByText("After, Today 06:52, This PC")).toBeVisible();
    });

    it("goes back on a phone from a version to the pictures, then to the history", async () => {
        await showPhone();
        await press("Show more files");
        const scroller = () => document.querySelector<HTMLElement>(".history")!;
        scroller().scrollTop = 180;
        scroller().dispatchEvent(new Event("scroll"));
        const phoneBack = () => press("Back");

        await openRow("Rain chart");
        expect(
            await screen.findByText("Tap a picture to open that page and try it."),
        ).toBeVisible();
        expect(screen.getByText("Rain chart")).toBeVisible();
        expect(screen.getByText("Today 06:52, This PC")).toBeVisible();
        expect(button("Bring back the old page")).toBeVisible();
        expect(button("Open page")).toBeNull();
        await press("More");
        expect(
            within(screen.getByRole("menu")).getByRole("menuitem", { name: "Open page" }),
        ).toBeVisible();
        await userEvent.keyboard("{Escape}");

        await press("Before");
        expect(await screen.findByText("Before, Today 06:52, This PC")).toBeVisible();

        await phoneBack();
        expect(await screen.findByRole("button", { name: "After" })).toBeVisible();

        await phoneBack();
        expect(await row("Frost chart")).toBeVisible();
        await waitFor(() => expect(scroller().scrollTop).toBe(180));
    });
});
