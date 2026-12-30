import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import type { EntryKind, LinkAnswer, LinkPlace } from "../../js/bindings";
import { AppStore } from "../../js/app/services/AppStore";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const GARDEN = FakeApi.REPO_ID;
const NAME = "Sample notes";

describe("a link from another app", () => {
    let world: World;
    let shed: string;

    const tabs = () => get(world.services.tabs.state).tabs.map((tab) => TabState.target(tab));
    const target = () => TabState.target(world.services.tabs.activeTab());
    const place = (path: string, kind: EntryKind = "Note", repo = GARDEN, at = Date.now()) =>
        ({ repo_id: repo, path, kind, modified_ms: at }) satisfies LinkPlace;
    const found = (path: string, kind?: EntryKind, repo?: string): LinkAnswer => ({
        kind: "Found",
        place: place(path, kind, repo),
    });
    const several = (): LinkAnswer => ({
        kind: "Several",
        notebook: NAME,
        name: "Water plan",
        places: [
            place("Water plan.md"),
            place("Water plan.md", "Note", shed, new Date(2020, 2, 3, 12).getTime()),
        ],
    });
    const arrive = (answer: LinkAnswer) => {
        world.api.openLink = answer;
        world.api.events.emitOpenLink();
    };
    const asked = () => screen.findByRole("heading", { name: `Which ${NAME}?` });
    const question = () => screen.queryByRole("heading", { name: `Which ${NAME}?` });
    const rows = () => screen.getAllByRole("button", { name: /changed/ });

    const show = async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        // The start has asked for a waiting link, so what comes now is heard.
        await waitFor(() => expect(world.api.linkTakes).toBeGreaterThan(0));
    };

    beforeEach(async () => {
        await World.clear();
        world = new World();
        const other = await world.api.addRepo({
            kind: "Open",
            root: "C:/samples/Shed",
            sync: false,
            make: false,
        });
        shed = other.id;
        for (const path of ["Water plan.md", "Beds/Page.html", "Rose.png", "Sow.py"]) {
            world.api.changeOnDisk(GARDEN, path, "words");
        }
        world.api.changeOnDisk(shed, "Water plan.md", "words");
    });

    it.each([
        ["Note", "Water plan.md", "note"],
        ["Artifact", "Beds/Page.html", "artifact"],
        ["Image", "Rose.png", "image"],
        ["Text", "Sow.py", "code"],
        ["Folder", "Beds", "set"],
    ] as const)("opens a %s in a tab of its own", async (kind, path, screenKind) => {
        await show();
        await world.services.tabs.open({ kind: "note", repoId: shed, path: "Water plan.md" });

        arrive(found(path, kind));

        await waitFor(() => expect(target()).toEqual({ kind: screenKind, repoId: GARDEN, path }));
        expect(tabs()).toHaveLength(2);
    });

    it("shows the tab of a file that is open already", async () => {
        await show();
        await world.services.tabs.open(world.note("Water plan.md"));
        await world.services.tabs.open(
            { kind: "note", repoId: shed, path: "Water plan.md" },
            { newTab: true },
        );

        arrive(found("Water plan.md"));

        await waitFor(() => expect(target()).toEqual(world.note("Water plan.md")));
        expect(tabs()).toHaveLength(2);
    });

    it("gives a PDF to the program of the system", async () => {
        const external = vi.spyOn(world.api, "openExternal");
        await show();

        arrive(found("Plan/Beds.pdf", "Pdf"));

        await waitFor(() => expect(external).toHaveBeenCalledWith(GARDEN, "Plan/Beds.pdf"));
        expect(tabs()).toHaveLength(0);
    });

    it.each([
        [found("Store/seeds.zip", "Other"), "Folium cannot show seeds.zip."],
        [
            { kind: "NoFile", notebook: "Garden", name: "Tomatoes.md" },
            "Tomatoes.md is not in Garden. It may have a new name or place, or it did not sync yet.",
        ],
        [
            { kind: "NoNotebook", notebook: "Garden" },
            "This device has no notebook with the name Garden.",
        ],
        [{ kind: "Unreadable" }, "Folium cannot read this link."],
    ] as [LinkAnswer, string][])("says why nothing opens: %o", async (answer, words) => {
        const told = vi.spyOn(world.services.overlays.toast, "tell");
        await show();

        arrive(answer);

        expect(await screen.findByText(words)).toBeInTheDocument();
        expect(told).toHaveBeenCalledWith(words);
        expect(tabs()).toHaveLength(0);
    });

    const overlays = () => world.services.overlays;
    const searchOpen = () => screen.queryByRole("dialog", { name: "Search" });
    const openSearch = async () => {
        world.services.search();
        await waitFor(() => expect(searchOpen()).toBeInTheDocument());
    };

    it.each([
        ["a note", found("Water plan.md")],
        ["a PDF", found("Plan/Beds.pdf", "Pdf")],
    ])("closes a panel before it opens %s", async (_, answer) => {
        const external = vi.spyOn(world.api, "openExternal");
        await show();
        await openSearch();

        arrive(answer);

        await waitFor(() => expect(searchOpen()).not.toBeInTheDocument());
        await waitFor(() => expect(tabs().length + external.mock.calls.length).toBe(1));
    });

    it("closes a menu and a question before it opens a file", async () => {
        await show();
        const answered = overlays().confirm.ask({ title: "Sure?", body: "", action: "Yes" });

        arrive(found("Water plan.md"));

        expect(await answered).toBe(false);
        await waitFor(() => expect(tabs()).toHaveLength(1));

        overlays().contextMenu.open(new MouseEvent("contextmenu"), "Plan", [
            { label: "Rename", icon: "copy", pick: () => {} },
        ]);
        expect(get(overlays().store.menu)).not.toBeNull();
        arrive(found("Rose.png", "Image"));

        await waitFor(() => expect(get(overlays().store.menu)).toBeNull());
    });

    it.each([
        { kind: "NoFile", notebook: "Garden", name: "Tomatoes.md" } as LinkAnswer,
        found("Store/seeds.zip", "Other"),
    ])("closes nothing for a message alone: %o", async (answer) => {
        await show();
        await openSearch();

        arrive(answer);

        await waitFor(() => expect(document.querySelector(".folium-toast")).not.toBeNull());
        expect(searchOpen()).toBeInTheDocument();
    });

    // To answer it with no would drop the text for good.
    it("leaves the question about a text that was not saved", async () => {
        const store = await AppStore.load();
        await store.set("lost_text", [{ id: "1", repoId: GARDEN, title: "Rose", text: "red" }]);
        await show();
        await screen.findByRole("heading", { name: "Rose was not saved" });

        arrive(found("Water plan.md"));

        await waitFor(() => expect(tabs()).toHaveLength(1));
        expect(screen.getByRole("heading", { name: "Rose was not saved" })).toBeInTheDocument();
        expect(await store.get("lost_text")).toHaveLength(1);
    });

    it("waits with its question until the lost text is answered", async () => {
        const store = await AppStore.load();
        await store.set("lost_text", [{ id: "1", repoId: GARDEN, title: "Rose", text: "red" }]);
        await show();
        await screen.findByRole("heading", { name: "Rose was not saved" });

        arrive(several());
        await waitFor(() => expect(world.api.linkTakes).toBeGreaterThan(1));
        await new Promise((done) => setTimeout(done, 20));

        expect(screen.getByRole("heading", { name: "Rose was not saved" })).toBeInTheDocument();
        expect(question()).not.toBeInTheDocument();
        expect(await store.get("lost_text")).toHaveLength(1);

        await fireEvent.click(screen.getByRole("button", { name: "Leave it" }));

        await asked();
        // The answer still counts: the question of the link did not take its place.
        await waitFor(async () => expect(await store.get("lost_text")).toHaveLength(0));
    });

    it("drops a waiting question when a later link comes", async () => {
        const store = await AppStore.load();
        await store.set("lost_text", [{ id: "1", repoId: GARDEN, title: "Rose", text: "red" }]);
        await show();
        await screen.findByRole("heading", { name: "Rose was not saved" });
        arrive(several());
        await waitFor(() => expect(world.api.linkTakes).toBeGreaterThan(1));
        arrive(found("Rose.png", "Image"));
        await waitFor(() => expect(target()?.path).toBe("Rose.png"));

        await fireEvent.click(screen.getByRole("button", { name: "Leave it" }));
        await new Promise((done) => setTimeout(done, 20));

        expect(question()).not.toBeInTheDocument();
    });

    it("follows a folium link that is pressed in a note", async () => {
        const link = "folium://notebook/Garden/f/Water%20plan.md";
        world.api.changeOnDisk(GARDEN, "Beds.md", `[Water](${link})\n\nlast`);
        vi.spyOn(world.api, "findLink").mockResolvedValue(found("Water plan.md"));
        await show();
        await world.services.tabs.open(world.note("Beds.md"));
        const shown = () => document.querySelector(".cm-content .cm-link")!;
        await waitFor(() => expect(shown()).not.toBeNull());

        await fireEvent.mouseDown(shown(), { button: 0 });

        await waitFor(() => expect(target()).toEqual(world.note("Water plan.md")));
    });

    const sixty = "Tomatoes ".repeat(7).slice(0, 60);
    const long = `${sixty}and beans`;
    const short = `${sixty.slice(0, 59)}\u2026`;

    it.each([
        [
            { kind: "NoFile", notebook: long, name: long },
            `${short} is not in ${short}. ` +
                "It may have a new name or place, or it did not sync yet.",
        ],
        [
            { kind: "NoNotebook", notebook: long },
            `This device has no notebook with the name ${short}.`,
        ],
        [
            { kind: "NoNotebook", notebook: sixty },
            `This device has no notebook with the name ${sixty}.`,
        ],
        [found(`Store/${long}`, "Other"), `Folium cannot show ${short}.`],
    ] as [LinkAnswer, string][])("cuts a long name of a link: %o", async (answer, words) => {
        const told = vi.spyOn(world.services.overlays.toast, "tell");
        await show();

        arrive(answer);

        await waitFor(() => expect(told).toHaveBeenCalledWith(words));
    });

    it("shows nothing for an earlier link that is answered late", async () => {
        await show();
        let late!: (answer: LinkAnswer) => void;
        const takes = vi.spyOn(world.api, "takeOpenLink");
        takes.mockImplementationOnce(() => new Promise((done) => (late = done)));
        takes.mockResolvedValueOnce(found("Rose.png", "Image"));
        world.api.events.emitOpenLink();
        world.api.events.emitOpenLink();
        await waitFor(() => expect(target()?.path).toBe("Rose.png"));

        late(found("Water plan.md"));
        await new Promise((done) => setTimeout(done, 20));

        expect(tabs()).toHaveLength(1);
    });

    it("says so when a link could not be taken", async () => {
        await show();
        vi.spyOn(world.api, "takeOpenLink").mockRejectedValueOnce("no");

        world.api.events.emitOpenLink();

        expect(await screen.findByText("Could not open the link.")).toBeInTheDocument();
    });

    it("keeps what was typed in a note that its own link names", async () => {
        const onDisk = async () => (await world.api.openDocument(GARDEN, "Water plan.md")).text;
        await show();
        await world.services.tabs.open(world.note("Water plan.md"));
        const editor = () => document.querySelector<HTMLElement>(".cm-editor")!;
        await waitFor(() => expect(editor()?.textContent).toContain("words"));
        const view = EditorView.findFromDOM(editor())!;
        view.dispatch({ changes: { from: 0, insert: "Rain " }, userEvent: "input.type" });
        expect(await onDisk()).toBe("words");

        arrive(found("Water plan.md"));
        await waitFor(() => expect(world.api.linkTakes).toBeGreaterThan(1));

        expect(tabs()).toEqual([world.note("Water plan.md")]);
        expect(view.state.doc.toString()).toBe("Rain words");
        expect(view.dom.isConnected).toBe(true);
        await waitFor(async () => expect(await onDisk()).toBe("Rain words"), { timeout: 4000 });
    });

    it("is one dialog for a screen reader while it asks", async () => {
        await show();

        arrive(several());

        await asked();
        expect(screen.getAllByRole("dialog")).toHaveLength(1);
        expect(screen.getByRole("dialog")).toHaveAccessibleName(`Which ${NAME}?`);
    });

    it("asks which notebook, and opens the file of the pressed row", async () => {
        await show();

        arrive(several());

        await asked();
        expect(
            screen.getByText("2 notebooks have this name, and both have Water plan."),
        ).toBeInTheDocument();
        expect(rows().map((row) => row.textContent?.replace(/\s+/g, " ").trim())).toEqual([
            "Sample notes changed today",
            "Shed changed 3 March 2020",
        ]);
        await fireEvent.click(rows()[1]);
        await waitFor(() =>
            expect(target()).toEqual({ kind: "note", repoId: shed, path: "Water plan.md" }),
        );
        expect(question()).not.toBeInTheDocument();
    });

    it("goes through the rows with the arrow keys", async () => {
        await show();
        arrive(several());
        await asked();
        await waitFor(() => expect(rows()[0]).toHaveFocus());

        await fireEvent.keyDown(rows()[0], { key: "ArrowDown" });
        expect(rows()[1]).toHaveFocus();
        await fireEvent.keyDown(rows()[1], { key: "ArrowDown" });
        expect(rows()[0]).toHaveFocus();
        await fireEvent.keyDown(rows()[0], { key: "ArrowUp" });
        expect(rows()[1]).toHaveFocus();
    });

    it.each([
        ["Escape", () => fireEvent.keyDown(document.body, { key: "Escape" })],
        ["Cancel", () => fireEvent.click(screen.getByRole("button", { name: "Cancel" }))],
        [
            "a press outside",
            async () => {
                const scrim = document.querySelector("[data-scrim]")!;
                await fireEvent.pointerDown(scrim);
                await fireEvent.click(scrim);
            },
        ],
        // What Back of a phone does with an open panel.
        ["Back", async () => world.services.overlays.store.dismiss()],
    ])("opens nothing when the question closes with %s", async (_, close) => {
        await show();
        arrive(several());
        await asked();

        await close();

        await waitFor(() => expect(question()).not.toBeInTheDocument());
        expect(tabs()).toHaveLength(0);
    });

    it("closes the question of the first link when a second comes", async () => {
        await show();
        arrive(several());
        await asked();

        arrive(found("Rose.png", "Image"));

        await waitFor(() => expect(target()?.path).toBe("Rose.png"));
        expect(question()).not.toBeInTheDocument();
        expect(tabs()).toHaveLength(1);
    });

    it("opens a link that waited at the start one time, after the kept tabs", async () => {
        const kept = new TabState("kept", [{ kind: "note", repoId: shed, path: "Water plan.md" }]);
        const store = await AppStore.load();
        await store.set("tabs", { tabs: [kept], activeId: kept.id });
        world.api.openLink = found("Water plan.md");

        await show();

        await waitFor(() => expect(target()).toEqual(world.note("Water plan.md")));
        world.api.events.emitOpenLink();
        await waitFor(() => expect(world.api.linkTakes).toBe(2));
        expect(tabs()).toEqual([
            { kind: "note", repoId: shed, path: "Water plan.md" },
            world.note("Water plan.md"),
        ]);
    });

    it("leaves a hidden notebook hidden", async () => {
        const store = await AppStore.load();
        await store.set("hidden_repos", [shed]);
        await show();

        arrive(found("Water plan.md", "Note", shed));

        await waitFor(() => expect(target()?.repoId).toBe(shed));
        await waitFor(() => expect(get(world.services.repos.current)).toBe(shed));
        expect(world.services.shown.isShown(shed)).toBe(false);
    });
});

describe("a link from another app, over an idea on a phone", () => {
    let world: World;

    beforeEach(async () => {
        await World.clear();
        // The window is as wide as a phone.
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get: () => 390,
        });
        world = new World(true);
        world.api.changeOnDisk(GARDEN, "Water plan.md", "words");
    });

    afterEach(() => {
        delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
        vi.restoreAllMocks();
    });

    const writeAndFollow = async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(world.api.linkTakes).toBeGreaterThan(0));
        await fireEvent.click(await screen.findByRole("button", { name: "Idea" }));
        const field = await screen.findByRole("textbox", { name: "Idea" });
        field.innerText = "Plant more basil";
        await fireEvent.input(field);

        world.api.openLink = {
            kind: "Found",
            place: { repo_id: GARDEN, path: "Water plan.md", kind: "Note", modified_ms: 0 },
        };
        world.api.events.emitOpenLink();

        await waitFor(() => expect(field).not.toBeInTheDocument());
    };

    it("offers the text of an idea that could not be saved", async () => {
        vi.spyOn(world.api, "createIdea").mockRejectedValue(new Error("disk full"));
        const offer = vi.spyOn(world.services.lost, "offer");

        await writeAndFollow();

        expect(
            await screen.findByRole("heading", { name: "The idea was not saved" }),
        ).toBeInTheDocument();
        expect(offer).toHaveBeenCalledExactlyOnceWith(GARDEN, "", "The idea", "Plant more basil");
    });

    it("offers nothing when the idea is saved", async () => {
        const create = vi.spyOn(world.api, "createIdea");
        const offer = vi.spyOn(world.services.lost, "offer");

        await writeAndFollow();

        await waitFor(() => expect(create).toHaveBeenCalled());
        await new Promise((done) => setTimeout(done, 20));
        expect(offer).not.toHaveBeenCalled();
    });
});
