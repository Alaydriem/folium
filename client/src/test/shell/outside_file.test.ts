import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GlyphPaths } from "../../components/look/parts/GlyphPaths";
import AppShell from "../../components/shell/AppShell.svelte";
import { TabState } from "../../components/shell/TabState";
import type { OpenedFile } from "../../js/bindings";
import { OutsideFile } from "../../js/app/outside/OutsideFile";
import { FakeApi } from "../fake_api";
import { World } from "./world";
// It keeps the page of the test from moving the selection inside a change.
import "../editor/open";

const PLACE = "outside:logger";
const README = "docs/README.md";

describe("a file outside a notebook", () => {
    let world: World;

    const tabs = () => get(world.services.tabs.state).tabs.map((tab) => TabState.target(tab));
    const target = () => TabState.target(world.services.tabs.activeTab());
    const note = (path: string, repoId = PLACE) => ({ kind: "note", repoId, path });
    const found = (path: string, repo = PLACE): OpenedFile => ({
        kind: "Found",
        place: { repo_id: repo, path, kind: "Note", modified_ms: 1 },
    });
    const show = async () => {
        const window = render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
        return window;
    };
    const shown = () => document.querySelector<HTMLElement>(".screen:not([hidden])")!;
    const editor = () => {
        const content = shown()?.querySelector<HTMLElement>(".cm-content");
        return content ? EditorView.findFromDOM(content) : null;
    };
    const text = () => editor()?.state.doc.toString();
    const reads = async (wanted: string) => waitFor(() => expect(text()).toBe(wanted));
    const open = async (path = README) => {
        world.api.arrive(found(path));
        await waitFor(() => expect(editor()).toBeTruthy());
    };

    beforeEach(async () => {
        await World.clear();
        world = new World();
        world.api.addOutside(PLACE, "soil-logger", {
            [README]: "Readings of the beds.\n",
            "plan.md": "Plan.\n",
        });
    });

    it("is told apart by its id", () => {
        expect(OutsideFile.is(PLACE)).toBe(true);
        expect(OutsideFile.is(FakeApi.REPO_ID)).toBe(false);
    });

    it("gives each file that arrives a tab, and shows the last one", async () => {
        await show();

        world.api.arrive(found(README), found("plan.md"));

        await waitFor(() => expect(target()).toEqual(note("plan.md")));
        expect(tabs()).toEqual([note(README), note("plan.md")]);
    });

    it("takes the files that waited before the window was there", async () => {
        world.api.arrive(found(README));

        await show();

        await waitFor(() => expect(target()).toEqual(note(README)));
    });

    it("selects the tab of a file that is open already", async () => {
        await show();
        world.api.arrive(found(README), found("plan.md"));
        await waitFor(() => expect(tabs()).toHaveLength(2));

        world.api.arrive(found(README));

        await waitFor(() => expect(target()).toEqual(note(README)));
        expect(tabs()).toHaveLength(2);
    });

    it("opens a file of a notebook as its note", async () => {
        world.api.changeOnDisk(FakeApi.REPO_ID, "Beds.md", "Beds.\n");
        await show();

        world.api.arrive(found("Beds.md", FakeApi.REPO_ID));

        await waitFor(() => expect(target()).toEqual(world.note("Beds.md")));
        expect(await screen.findByRole("button", { name: "Add to this note" })).toBeVisible();
    });

    it("says that a file is not there any more", async () => {
        await show();

        world.api.arrive({ kind: "Gone", name: "README.md" });

        expect(await screen.findByText("README.md is not there any more.")).toBeInTheDocument();
        expect(tabs()).toHaveLength(0);
    });

    it("says that a file could not be opened", async () => {
        await show();

        world.api.arrive({ kind: "Failed", name: "aux.md" });

        expect(await screen.findByText("Could not open aux.md.")).toBeInTheDocument();
        expect(tabs()).toHaveLength(0);
    });

    it("has a gray dot on its tab", async () => {
        await show();
        await open();

        const tab = screen.getByRole("tab", { name: "README" });

        expect(tab.querySelector<HTMLElement>(".dot")?.style.background).toBe("var(--color-quiet)");
    });

    it("shows its folder and that it is in no notebook", async () => {
        await show();
        await open();

        await waitFor(() => expect(shown().querySelector(".folder")).toBeInTheDocument());
        const folder = shown().querySelector(".folder")!.textContent!.replace(/\s+/g, " ");
        expect(folder.trim()).toBe("soil-logger / docs");
        expect(screen.getByText("Not in a notebook")).toBeInTheDocument();
    });

    it("has only Info in the panel, with the full folder", async () => {
        const dates = vi.spyOn(world.api, "noteDates");
        await show();
        await open();

        // The kept choice says whether the panel is open already.
        if (!screen.queryByRole("tab", { name: "Info" })) {
            await fireEvent.click(screen.getByRole("button", { name: "Note details" }));
        }

        expect(await screen.findByRole("tab", { name: "Info" })).toBeInTheDocument();
        expect(screen.queryByRole("tab", { name: "Relations" })).not.toBeInTheDocument();
        expect(screen.getByText("C:/samples/soil-logger/docs")).toBeInTheDocument();
        expect(screen.getByText("Words")).toBeInTheDocument();
        expect(screen.queryByText("Created")).not.toBeInTheDocument();
        expect(dates).not.toHaveBeenCalled();
    });

    it("offers nothing that needs a notebook", async () => {
        const tree = vi.spyOn(world.api, "listTree");
        const left = vi.spyOn(world.api, "noteLeft");
        await show();
        await open();

        expect(screen.queryByRole("button", { name: "Add to this note" })).toBeNull();
        expect(screen.queryByText("Press Enter to rename")).toBeNull();
        expect(shown().querySelector("h1")).not.toHaveAttribute("contenteditable");
        expect(tree.mock.calls.filter(([repo]) => repo === PLACE)).toHaveLength(0);

        await fireEvent.contextMenu(screen.getByRole("tab", { name: "README" }));
        expect(await screen.findByRole("menuitem", { name: /Show in sidebar/ })).toHaveAttribute(
            "aria-disabled",
            "true",
        );
        await fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

        const view = editor()!;
        view.dispatch({ selection: { anchor: 0, head: 8 } });
        await fireEvent.contextMenu(view.contentDOM, { button: 2 });
        expect(await screen.findByRole("menuitem", { name: /Make a link/ })).toBeInTheDocument();
        for (const name of [/Move to a new note/, /Insert a link/, /Insert an artifact/]) {
            expect(screen.queryByRole("menuitem", { name })).toBeNull();
        }
        expect(left).not.toHaveBeenCalled();
    });

    it("shows new text from the disk when nothing is typed, and saves nothing", async () => {
        const save = vi.spyOn(world.api, "saveDocument");
        await show();
        await open();

        world.api.changeOnDisk(PLACE, README, "New readings.\n");

        await reads("New readings.\n");
        expect(save).not.toHaveBeenCalled();
    });

    it("watches the file before it reads it, until the tab closes", async () => {
        const watch = vi.spyOn(world.api, "watchOutside");
        const read = vi.spyOn(world.api, "openDocument");
        await show();
        await open();

        expect(watch).toHaveBeenCalledWith(PLACE, README, true);
        expect(watch.mock.invocationCallOrder[0]).toBeLessThan(read.mock.invocationCallOrder[0]);

        await world.services.tabs.close(world.services.tabs.activeTab()!.id);

        await waitFor(() => expect(watch).toHaveBeenLastCalledWith(PLACE, README, false));
    });

    it("keeps its tab over a restart", async () => {
        const first = await show();
        await open();
        await world.services.tabs.saved();
        first.unmount();

        const next = new World(false, false, true, world.api);
        world = next;
        await show();

        await waitFor(() => expect(target()).toEqual(note(README)));
        await reads("Readings of the beds.\n");
    });

    it("says after a restart that a deleted file is gone, and makes no file", async () => {
        const first = await show();
        await open();
        await world.services.tabs.saved();
        first.unmount();
        world.api.removeOnDisk(PLACE, README);
        const save = vi.spyOn(world.api, "saveDocument");
        const merge = vi.spyOn(world.api, "mergeDocument");

        world = new World(false, false, true, world.api);
        await show();

        expect(await screen.findByText("README is gone")).toBeVisible();
        expect(save).not.toHaveBeenCalled();
        expect(merge).not.toHaveBeenCalled();
        await expect(world.api.openDocument(PLACE, README)).rejects.toBeTruthy();
    });

    it("shows the file again when it comes back", async () => {
        const save = vi.spyOn(world.api, "saveDocument");
        const merge = vi.spyOn(world.api, "mergeDocument");
        await show();
        await open();

        world.api.removeOnDisk(PLACE, README);
        expect(await screen.findByText("README is gone")).toBeVisible();
        world.api.changeOnDisk(PLACE, README, "Back again.\n");

        await waitFor(() => expect(screen.queryByText("README is gone")).toBeNull());
        await reads("Back again.\n");
        expect(save).not.toHaveBeenCalled();
        expect(merge).not.toHaveBeenCalled();
    });

    it("says that the folder is not known, and not that the file is gone", async () => {
        const read = vi.spyOn(world.api, "openDocument");
        await show();

        world.api.arrive(found(README, "outside:forgotten"));

        const words =
            "Folium does not know the folder of this file any more. Open it again from its folder.";
        expect(await screen.findByText(words)).toBeVisible();
        expect(screen.queryByText("README is gone")).toBeNull();
        expect(read).not.toHaveBeenCalled();
        await fireEvent.click(screen.getByRole("button", { name: "Close tab" }));
        await waitFor(() => expect(tabs()).toHaveLength(0));
    });

    // The person and another program write the same words before the save.
    const both = async (path: string, repoId: string) => {
        editor()!.dispatch({ changes: { from: 0, insert: "Wet. " }, userEvent: "input.type" });
        world.api.changeOnDisk(repoId, path, "Dry. Readings of the beds.\n");
        await waitFor(() => expect(world.api.mergeDocument).toHaveBeenCalled(), { timeout: 4000 });
    };

    it("tells the name of the second file that a merge made", async () => {
        const merge = vi.spyOn(world.api, "mergeDocument");
        await show();
        await open();

        await both(README, PLACE);

        const { kept_beside } = await merge.mock.results[0].value;
        const name = kept_beside!.split("/").pop();
        const words = `Both changed the same words. The other text is in ${name}.`;
        expect(await screen.findByText(words)).toBeInTheDocument();
    });

    it("tells nothing of a second file for a note of a notebook", async () => {
        const merge = vi.spyOn(world.api, "mergeDocument");
        world.api.changeOnDisk(FakeApi.REPO_ID, "Beds.md", "Readings of the beds.\n");
        await show();
        world.api.arrive(found("Beds.md", FakeApi.REPO_ID));
        await waitFor(() => expect(editor()).toBeTruthy());

        await both("Beds.md", FakeApi.REPO_ID);

        expect((await merge.mock.results[0].value).kept_beside).toBeTruthy();
        expect(screen.queryByText(/Both changed the same words/)).toBeNull();
    });

    const info = async () => {
        if (!screen.queryByRole("tab", { name: "Info" })) {
            await fireEvent.click(screen.getByRole("button", { name: "Note details" }));
        }
        await screen.findByRole("tab", { name: "Info" });
    };

    it("lists a picture and a link, and the list follows a save", async () => {
        world.api.changeOnDisk(PLACE, README, "[[plan]]\n");
        await show();
        await open();
        await info();
        expect(await screen.findByRole("button", { name: "plan" })).toBeInTheDocument();
        expect(screen.queryByText(/linked note/)).toBeNull();

        editor()!.dispatch({ changes: { from: 0, insert: "[[bed.png]] " } });

        const row = await screen.findByRole("button", { name: "bed.png" }, { timeout: 4000 });
        expect(row).toBeInTheDocument();
        expect(screen.queryByText("No media")).toBeNull();
    });

    it("does not show a note of a notebook as missing, and opens it from its row", async () => {
        world.api.changeOnDisk(FakeApi.REPO_ID, "Beds.md", "Beds.\n");
        const place = {
            repo_id: FakeApi.REPO_ID,
            path: "Beds.md",
            kind: "Note" as const,
            modified_ms: 1,
        };
        const link = {
            from_path: README,
            to_path: null,
            raw: "[[Beds]]",
            start: 0,
            end: 8,
            sentence: "",
            choices: [],
            place,
        };
        vi.spyOn(world.api, "noteLinks").mockResolvedValue({ outgoing: [link], incoming: [] });
        vi.spyOn(world.api, "resolveLink").mockResolvedValue({
            path: null,
            heading: null,
            choices: [],
            places: [place],
        });
        await show();
        await open();
        await info();

        const row = await screen.findByRole("button", { name: "Beds" });
        expect(row).not.toHaveClass("missing");
        await fireEvent.click(row);

        await waitFor(() => expect(target()).toEqual(world.note("Beds.md")));
    });

    it("has a folder beside the words that it is in no notebook", async () => {
        await show();
        await open();

        const item = screen.getByText("Not in a notebook").closest(".meta")!;

        expect(item.querySelector("path")).toHaveAttribute("d", GlyphPaths.all.folder);
    });

    describe("in a window as narrow as a phone", () => {
        beforeEach(() => {
            Object.defineProperty(HTMLElement.prototype, "clientWidth", {
                configurable: true,
                get: () => 400,
            });
        });
        afterEach(() => Reflect.deleteProperty(HTMLElement.prototype, "clientWidth"));

        const edit = async () => {
            await fireEvent.focusIn(editor()!.contentDOM);
            return screen.findByRole("toolbar", { name: "Edit" });
        };

        it("offers under More only what needs no notebook, and reads no tree", async () => {
            const tree = vi.spyOn(world.api, "listTree");
            await show();
            await open();

            await fireEvent.click(await screen.findByRole("button", { name: "More" }));

            const items = await screen.findAllByRole("menuitem");
            expect(items.map((item) => item.textContent?.trim())).toEqual(["Open with..."]);
            expect(tree.mock.calls.filter(([repo]) => repo === PLACE)).toHaveLength(0);
        });

        it("has no More button with nothing to offer", async () => {
            world = new World(false, false, false, world.api);
            await show();
            await open();

            expect(await screen.findByRole("button", { name: "Note details" })).toBeVisible();
            expect(screen.queryByRole("button", { name: "More" })).toBeNull();
        });

        it("has no link, artifact or attach button above the keyboard", async () => {
            await show();
            await open();

            await edit();

            expect(screen.getByRole("button", { name: "Bold" })).toBeInTheDocument();
            for (const name of ["Link", "Artifact", "Attach file"]) {
                expect(screen.queryByRole("button", { name })).toBeNull();
            }
        });

        it("offers no move to a new note for chosen words, and links them", async () => {
            await show();
            await open();
            await edit();

            editor()!.dispatch({ selection: { anchor: 0, head: 8 } });
            const bar = await screen.findByRole("toolbar", { name: "Format" });
            await fireEvent.click(within(bar).getByRole("button", { name: "More" }));
            expect(screen.getByRole("menuitem", { name: /Search for this/ })).toBeInTheDocument();
            expect(screen.queryByRole("menuitem", { name: /Move to a new note/ })).toBeNull();

            await fireEvent.click(within(bar).getByRole("button", { name: "Link" }));
            expect(text()).toBe("[[Readings]] of the beds.\n");
        });

        it("follows a note of a notebook that is shown after an outside file", async () => {
            world.api.changeOnDisk(FakeApi.REPO_ID, "Beds.md", "One two three.\n");
            await show();
            await open();
            expect(await screen.findByText("4 words")).toBeInTheDocument();

            await world.services.tabs.open(world.note("Beds.md"));
            expect(await screen.findByText("3 words")).toBeInTheDocument();
            world.api.changeOnDisk(FakeApi.REPO_ID, "Beds.md", "One two.\n");

            expect(await screen.findByText("2 words")).toBeInTheDocument();
        });

        it("counts the words again after a change on the disk", async () => {
            await show();
            await open();
            expect(await screen.findByText("4 words")).toBeInTheDocument();

            world.api.changeOnDisk(PLACE, README, "Two words.\n");

            expect(await screen.findByText("2 words")).toBeInTheDocument();
        });
    });

    it("keeps typed text when the file goes, as a note does", async () => {
        await show();
        await open();

        editor()!.dispatch({ changes: { from: 0, insert: "Wet. " }, userEvent: "input.type" });
        world.api.removeOnDisk(PLACE, README);

        expect(
            await screen.findByText(/It is back, because you typed in it/, {}, { timeout: 4000 }),
        ).toBeVisible();
        expect((await world.api.openDocument(PLACE, README)).text).toBe(
            "Wet. Readings of the beds.\n",
        );
        expect(screen.queryByText("README is gone")).toBeNull();
    });

    it("says that a file that is there did not open, and not that it is gone", async () => {
        vi.spyOn(world.api, "openDocument").mockRejectedValue("no permission");
        await show();

        world.api.arrive(found(README));

        expect(await screen.findByText("This note did not open.")).toBeVisible();
        expect(screen.queryByText("README is gone")).toBeNull();
    });

    it("keeps its tab when the notebooks are read again", async () => {
        await show();
        await open();
        await world.services.tabs.open(
            { kind: "note", repoId: PLACE, path: "plan.md" },
            { newTab: true },
        );
        await world.services.tabs.close(world.services.tabs.activeTab()!.id);

        await world.services.repos.load();

        expect(tabs()).toEqual([note(README)]);
        await world.services.tabs.reopen();
        expect(tabs()).toEqual([note(README), note("plan.md")]);
    });
});
