import { render, screen, waitFor } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NoteInfo from "../../components/editor/NoteInfo.svelte";
import { NoteDatesReader } from "../../js/app/editor/NoteDatesReader";
import { NoteDatesText } from "../../js/app/editor/NoteDatesText";
import { NotePanelChoice } from "../../js/app/editor/NotePanelChoice";
import type { NoteTarget } from "../../js/app/editor/NoteTarget";
import { AppStore } from "../../js/app/services/AppStore";
import type { NoteDates } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import ScreenHarness from "./ScreenHarness.svelte";

const now = new Date(2026, 11, 26, 12, 0);
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour).getTime();
const dates = (change: Partial<NoteDates> = {}): NoteDates => ({
    created_ms: new Date(2026, 6, 14).getTime(),
    committed: true,
    updated_ms: at(26, 11),
    ...change,
});

describe("the dates of a note", () => {
    it("say nothing while they load, and say so when they are not known", () => {
        expect(NoteDatesText.created(null, now)).toBe("");
        expect(NoteDatesText.updated(null, now)).toBe("");
        expect(NoteDatesText.created("failed", now)).toBe("Not known");
        expect(NoteDatesText.updated("failed", now)).toBe("Not known");
    });

    it("tell a note with no commit from one whose first commit is not here", () => {
        const first = { created_ms: null };
        expect(NoteDatesText.created(dates(), now)).toBe("14 July");
        expect(NoteDatesText.created(dates({ ...first, committed: false }), now)).toBe(
            "No version yet",
        );
        expect(NoteDatesText.created(dates(first), now)).toBe("Not known");
    });

    it("give the age of a change for seven days, and then its day", () => {
        expect(NoteDatesText.updated(dates(), now)).toBe("1 h ago");
        expect(NoteDatesText.updated(dates({ updated_ms: at(20) }), now)).toBe("6 days ago");
        expect(NoteDatesText.updated(dates({ updated_ms: at(19) }), now)).toBe("19 December");
    });

    it("drop a late answer for the note that was open before", async () => {
        const api = new FakeApi();
        const answers: Record<string, (found: NoteDates) => void> = {};
        api.noteDates = (_repo, path) => new Promise((done) => (answers[path] = done));
        const reader = new NoteDatesReader(api);

        void reader.read("sample", "Old.md");
        void reader.read("sample", "New.md");
        answers["New.md"](dates({ updated_ms: 2 }));
        answers["Old.md"](dates({ updated_ms: 1 }));

        await waitFor(() => expect(get(reader.dates)).toMatchObject({ updated_ms: 2 }));
    });
});

describe("the facts of a note", () => {
    const target = (change: Partial<NoteTarget>): NoteTarget => ({
        key: change.name ?? "",
        name: "",
        path: null,
        kind: "note",
        raw: "",
        ...change,
    });
    const props = {
        counts: { words: 840, characters: 4912, lines: 96 },
        selected: null,
        dates: dates(),
        media: [],
        files: [],
        onfollow: vi.fn(),
    };
    const row = (label: string) => screen.getByText(label).closest("div")!;

    it("show the selected part of each count before the whole", async () => {
        const { rerender } = render(NoteInfo, props);
        expect(row("Words")).toHaveTextContent(/^Words\s*840$/);
        expect(row("Characters")).toHaveTextContent("4,912");
        expect(row("Reading time")).toHaveTextContent("5 min");

        await rerender({ ...props, selected: { words: 12, characters: 61, lines: 1 } });

        expect(row("Words")).toHaveTextContent("12 / 840");
        expect(row("Lines")).toHaveTextContent("1 / 96");
        expect(screen.getByText("12")).toHaveClass("part");
    });

    it("say when there is no media and no link", () => {
        render(NoteInfo, props);
        screen.getByText("No media");
        screen.getByText("No links");
    });

    it("follow a target that is pressed, but not a missing file", async () => {
        const onfollow = vi.fn();
        const thyme = target({ name: "Thyme", path: "Plants/Thyme.md", raw: "[[Thyme]]" });
        const gone = target({ name: "Gone", raw: "[[Gone]]" });
        const map = target({ name: "map.png", kind: "image", raw: "[[map.png]]" });
        const list = target({ name: "Old list", raw: "[a](Old%20list.md)" });
        render(NoteInfo, { ...props, media: [map], files: [thyme, gone, list], onfollow });

        for (const name of ["Thyme", "Gone", "map.png", "Old list"]) {
            await userEvent.click(screen.getByRole("button", { name }));
        }

        expect(onfollow.mock.calls.map(([followed]) => followed.name)).toEqual(["Thyme", "Gone"]);
        expect(screen.getByRole("button", { name: "Thyme" })).toHaveAttribute(
            "title",
            "Plants/Thyme.md",
        );
    });
});

describe("the panel of a note", () => {
    let world: World;
    const path = "Garden/Tomatoes.md";
    const panel = () => screen.queryByRole("region", { name: "Note details" });
    const button = () => screen.getByRole("button", { name: "Note details" });
    const stored = async (key: string) => (await AppStore.load()).get(key);
    const show = () =>
        render(ScreenHarness, { services: world.services, repoId: FakeApi.REPO_ID, path });

    beforeEach(async () => {
        await World.clear();
        await NotePanelChoice.shared.setOpen(true);
        await NotePanelChoice.shared.setTab("info");
        world = new World();
        world.api.changeOnDisk(FakeApi.REPO_ID, path, "Two words\n");
        await world.services.repos.start();
        await world.services.tree.load(FakeApi.REPO_ID);
    });

    afterEach(() => vi.restoreAllMocks());

    it("closes beside the note, and the choice is saved for the next note", async () => {
        const save = vi.spyOn(await AppStore.load(), "save");
        show();
        await waitFor(() => expect(panel()).toBeInTheDocument());

        await userEvent.click(screen.getByRole("button", { name: "Close note details" }));

        await waitFor(() => expect(panel()).toBeNull());
        expect(await stored("note_panel_open")).toBe(false);
        expect(save).toHaveBeenCalled();
        const again = new NotePanelChoice();
        await again.load();
        expect(get(again.open)).toBe(false);

        await userEvent.click(button());
        expect(panel()).toBeInTheDocument();
        expect(await stored("note_panel_open")).toBe(true);
    });

    it("keeps the chosen tab", async () => {
        show();
        await userEvent.click(await screen.findByRole("tab", { name: "Relations" }));

        screen.getByRole("region", { name: "Relations" });
        await waitFor(async () => expect(await stored("note_panel_tab")).toBe("relations"));
    });

    it("opens over a narrow note, and closing it there changes no saved choice", async () => {
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
        show();
        await waitFor(() => expect(button()).toHaveAttribute("aria-expanded", "false"));
        expect(panel()).toBeNull();

        await userEvent.click(button());
        expect(panel()).toBeInTheDocument();
        await userEvent.keyboard("{Escape}");

        await waitFor(() => expect(panel()).toBeNull());
        expect(await stored("note_panel_open")).toBe(true);
    });

    it("reads the dates again after a save of this note and after a sync", async () => {
        const read = vi.spyOn(world.api, "noteDates");
        show();
        await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
        // The listeners come after the first draw.
        await waitFor(() => {
            world.api.events.emitRepoChanged({
                repo_id: FakeApi.REPO_ID,
                paths: [path],
                source: "Saved",
            });
            expect(read.mock.calls.length).toBeGreaterThan(1);
        });

        read.mockClear();
        world.api.events.emitRepoChanged({
            repo_id: FakeApi.REPO_ID,
            paths: ["Garden/Other.md"],
            source: "Saved",
        });
        world.api.setSyncState(FakeApi.REPO_ID, { kind: "Running" });
        expect(read).not.toHaveBeenCalled();
        world.api.setSyncState(FakeApi.REPO_ID, { kind: "Idle", at_ms: 1, local: false });
        expect(read).toHaveBeenCalledTimes(1);
    });
});
