import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneShell } from "../../components/phone/PhoneShell";
import { NoteEditor } from "../../js/app/editor/NoteEditor";
import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import BarHarness from "./BarHarness.svelte";
import LostHarness from "./LostHarness.svelte";

const TEXT = ["# Sowing", "Seeds.", "## Tomatoes", "Red.", "# Harvest", "Baskets."].join("\n");

describe("the title bar of a phone", () => {
    let world: World;
    let phone: PhoneShell;
    const repoId = FakeApi.REPO_ID;

    beforeEach(async () => {
        await World.clear();
        world = new World(true);
        phone = new PhoneShell(world.services);
        phone.start();
        phone.narrow = true;
        await world.services.repos.start();
        await world.services.tree.load(repoId);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        NoteGraphRequests.shared.close(repoId, "Water plan.md");
    });

    const show = async (path: string, text: string) => {
        world.api.openDocument = async () => ({
            path,
            text,
            version: "v1",
            line_end: "Lf",
            bom: false,
            read_only: null,
            modified_ms: 0,
        });
        await world.services.tabs.open(world.note(path));
        return render(BarHarness, { props: { services: world.services, phone, repoId, path } });
    };

    const banner = () => screen.getAllByRole("banner")[0];
    const title = () => screen.findByRole("button", { name: "Headings of Water plan" });

    // The page has no layout here, so it is given a height and the line at its top.
    const scrollTo = async (line: number, scrolled: number) => {
        const scroller = window.document.querySelector<HTMLElement>(".note-page .scroll")!;
        Object.defineProperty(scroller, "clientHeight", { value: 100, configurable: true });
        Object.defineProperty(scroller, "scrollHeight", { value: 500, configurable: true });
        vi.spyOn(NoteEditor.prototype, "linesAt").mockReturnValue([line, line + 1]);
        scroller.scrollTop = scrolled;
        await fireEvent.scroll(scroller);
    };

    it("shows the name and the folder before any scroll", async () => {
        await show("Garden/Beds/Water plan.md", `Intro.\n${TEXT}`);

        expect(banner()).toHaveTextContent("Water plan");
        expect(banner()).toHaveTextContent("Garden / Beds");
        expect(await title()).toBeInTheDocument();
    });

    it("shows the name of the repo for a note at the top of it", async () => {
        await show("Water plan.md", TEXT);
        const repo = (await world.api.listRepos()).find((one) => one.id === repoId)!;

        await waitFor(() => expect(banner()).toHaveTextContent(repo.name));
    });

    it("shows the heading under the name after a scroll, and fills the line", async () => {
        await show("Garden/Beds/Water plan.md", `Intro.\n${TEXT}`);
        await title();

        await scrollTo(5, 100);

        await waitFor(() => expect(banner()).toHaveTextContent("Tomatoes"));
        expect(banner()).not.toHaveTextContent("Garden / Beds");
        const line = window.document.querySelector<HTMLElement>("[data-part]")!;
        expect(line.dataset.part).toBe("0.25");
    });

    it("opens the headings from the name, and goes to one without the keyboard", async () => {
        await show("Water plan.md", TEXT);
        const go = vi.spyOn(NoteEditor.prototype, "goToLine");

        await fireEvent.click(await title());
        expect(await screen.findByRole("dialog", { name: "Water plan" })).toBeInTheDocument();
        await fireEvent.click(screen.getByRole("button", { name: "Harvest" }));

        expect(go).toHaveBeenCalledWith(5, false);
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(window.document.activeElement?.closest(".cm-content")).toBeFalsy();
    });

    it("closes the headings with back before it leaves the note", async () => {
        await show("Water plan.md", TEXT);
        await fireEvent.click(await title());
        await screen.findByRole("dialog", { name: "Water plan" });

        expect(await phone.back()).toBe(true);

        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(banner()).toHaveTextContent("Water plan");
    });

    it("shows the folder while a first heading is still under the top edge", async () => {
        vi.spyOn(EditorView.prototype, "documentTop", "get").mockReturnValue(100);
        await show("Garden/Beds/Water plan.md", TEXT);
        await title();
        const scroller = window.document.querySelector<HTMLElement>(".note-page .scroll")!;
        const lines = vi.spyOn(NoteEditor.prototype, "linesAt");

        await fireEvent.scroll(scroller);
        await waitFor(() => expect(lines).toHaveBeenCalled());

        expect(banner()).toHaveTextContent("Garden / Beds");
        expect(banner()).not.toHaveTextContent("Sowing");
    });

    it("goes to a heading where it is in the text as it is now", async () => {
        await show("Water plan.md", TEXT);
        const go = vi.spyOn(NoteEditor.prototype, "goToLine");
        await fireEvent.click(await title());
        await screen.findByRole("dialog", { name: "Water plan" });
        const view = EditorView.findFromDOM(window.document.querySelector(".cm-editor")!)!;
        view.dispatch({ changes: { from: 0, insert: "New.\n\n" } });

        await fireEvent.click(screen.getByRole("button", { name: "Harvest" }));

        expect(go).toHaveBeenCalledWith(7, false);
    });

    it("closes the graph of the note before it goes to a heading", async () => {
        const graphs = NoteGraphRequests.shared;
        await show("Water plan.md", TEXT);
        await title();
        graphs.show(repoId, "Water plan.md");
        const open: boolean[] = [];
        vi.spyOn(NoteEditor.prototype, "goToLine").mockImplementation(() => {
            open.push(get(graphs.open).has(NoteGraphRequests.key(repoId, "Water plan.md")));
        });

        await fireEvent.click(await title());
        await fireEvent.click(await screen.findByRole("button", { name: "Harvest" }));

        await waitFor(() => expect(open).toEqual([false]));
    });

    it("keeps a way back for a picture that is gone", async () => {
        const back = vi.spyOn(phone, "back");
        render(LostHarness, {
            props: {
                services: world.services,
                phone,
                target: { kind: "image", repoId, path: "Garden/gone.png" },
            },
        });
        await screen.findByRole("heading", { name: "gone.png is gone" });

        await fireEvent.click(screen.getByRole("button", { name: "Back" }));

        expect(back).toHaveBeenCalled();
    });

    it.each([
        ["is gone", "gone is gone"],
        ["has lost its repo", "The folder of this notebook is gone"],
    ])("keeps a way back for an artifact that %s", async (how, heading) => {
        if (how === "has lost its repo") {
            const repos = await world.api.listRepos();
            vi.spyOn(world.api, "listRepos").mockResolvedValue(
                repos.map((one) => ({ ...one, missing: true })),
            );
            await world.services.repos.start();
        }
        const back = vi.spyOn(phone, "back");
        render(LostHarness, {
            props: {
                services: world.services,
                phone,
                target: { kind: "artifact", repoId, path: "Garden/gone.html" },
            },
        });
        await screen.findByRole("heading", { name: heading });

        await fireEvent.click(screen.getByRole("button", { name: "Back" }));

        expect(back).toHaveBeenCalled();
    });

    it("shows the last heading in sight at the end of the note", async () => {
        await show("Water plan.md", TEXT);
        await title();
        const scroller = window.document.querySelector<HTMLElement>(".note-page .scroll")!;
        Object.defineProperty(scroller, "clientHeight", { value: 100, configurable: true });
        Object.defineProperty(scroller, "scrollHeight", { value: 500, configurable: true });
        // The top line is under the first heading, and the last heading is below it.
        vi.spyOn(NoteEditor.prototype, "linesAt").mockReturnValue([2, 6]);

        scroller.scrollTop = 200;
        await fireEvent.scroll(scroller);
        await waitFor(() => expect(banner()).toHaveTextContent("Sowing"));
        scroller.scrollTop = 400;
        await fireEvent.scroll(scroller);
        await waitFor(() => expect(banner()).toHaveTextContent("Harvest"));
    });

    it("opens the menu of a picture with its folder and kind", async () => {
        const target = { kind: "image", repoId, path: "Garden/Beds/bed.png" } as const;
        render(LostHarness, { props: { services: world.services, phone, target, bar: true } });

        await fireEvent.click(screen.getByRole("button", { name: "More for bed.png" }));

        const menu = get(world.services.overlays.store.menu);
        expect(menu).toMatchObject({ detail: "Garden / Beds", kind: "image" });
    });

    it("has no button for the name of a note without headings", async () => {
        await show("Garden/Water plan.md", "Only words.");

        await waitFor(() => expect(window.document.querySelector("[data-part]")).not.toBeNull());
        await waitFor(() =>
            expect(window.document.querySelector("[data-part]")).toHaveAttribute("data-part", "1"),
        );
        expect(screen.queryByRole("button", { name: "Headings of Water plan" })).toBeNull();
        expect(banner()).toHaveTextContent("Water plan");
    });
});
