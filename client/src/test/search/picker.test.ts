import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import type { Component } from "svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import PhoneBottom from "../../components/phone/PhoneBottom.svelte";
import { PhoneShell } from "../../components/phone/PhoneShell";
import Picker from "../../components/search/Picker.svelte";
import type { PickerChoice } from "../../js/app/search/PickerChoice";
import { PickerManager } from "../../js/app/search/PickerManager";
import { TypedMarks } from "../../js/app/search/TypedMarks";
import type { SearchRequest, SearchResponse } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import BarHarness from "../phone/BarHarness.svelte";
import PageHarness from "../phone/PageHarness.svelte";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;
const FROM = "Plants/Beds/Water plan.md";

let world: World;
let phone: PhoneShell;

beforeEach(async () => {
    await World.clear();
    world = new World(true);
    phone = new PhoneShell(world.services);
    phone.narrow = true;
    const add = (path: string, text: string) => world.api.changeOnDisk(REPO, path, text);
    add(FROM, "See ");
    add("Plants/Beds/Thyme.md", "A low herb.");
    add("Plants/Beds/Herb corner.md", "Cut the thyme back.");
    add("Seasons/Beds last year.md", "Nothing here.");
    add("Plants/Beds/Bed map.html", "<p>map</p>");
    add("Seed orders/Seed catalogue.pdf", "pdf");
    await world.services.repos.start();
    await world.services.tree.load(REPO);
});

function open(props: Partial<Record<string, unknown>> = {}) {
    const picked: PickerChoice[] = [];
    const closed = vi.fn();
    render(PageHarness, {
        props: {
            services: world.services,
            phone,
            page: Picker as unknown as Component<Record<string, unknown>>,
            props: {
                repoId: REPO,
                fromPath: FROM,
                start: "notes",
                onpick: (choice: PickerChoice) => picked.push(choice),
                onclose: closed,
                ...props,
            },
        },
    });
    return { picked, closed };
}

const field = () => screen.getByRole<HTMLInputElement>("textbox");
const type = (value: string) => fireEvent.input(field(), { target: { value } });
const text = (element: Element) => element.textContent!.replace(/\s+/g, " ").trim();
const rows = () => screen.queryAllByRole("option").map(text);
const row = (title: string) => screen.getByRole("option", { name: new RegExp(title) });
const dialog = () => screen.getByRole("dialog");

describe("the picker before a word is typed", () => {
    it("shows the newest files as Recent, and counts them in the field", async () => {
        open();
        const request: SearchRequest = {
            query: "",
            repo_ids: [REPO],
            folder: null,
            kinds: ["Note"],
            fields: ["Title", "Folder", "Text"],
            from_path: FROM,
            limit: 0,
            moving: [],
        };
        const { found } = await world.api.search(request);
        await waitFor(() => expect(rows().length).toBe(found));
        expect(screen.getByText("Recent")).toBeInTheDocument();
        expect(screen.getByText("A tap adds a link")).toBeInTheDocument();
        expect(field().placeholder).toBe(`Search ${found} notes`);
        expect(rows()[0]).toContain("Beds last year");
        expect(screen.queryByRole("button", { name: /New note/ })).toBeNull();
    });

    it("says on artifacts that a tap shows the file, and marks one that only gets a link", async () => {
        open({ start: "artifacts" });
        await waitFor(() => expect(rows().length).toBeGreaterThan(1));
        expect(screen.getByText("A tap shows it in the note")).toBeInTheDocument();
        expect(text(row("Seed catalogue"))).toContain("Adds a link");
        expect(text(row("Bed map"))).not.toContain("Adds a link");
    });

    it("asks for the picture of a page in view that has none", async () => {
        // The page of a test tells of no row that comes in view.
        vi.stubGlobal("IntersectionObserver", undefined);
        onTestFinished(() => void vi.unstubAllGlobals());
        const taken = vi.spyOn(world.api, "artifactPreview");
        open({ start: "artifacts" });
        await waitFor(() => expect(taken).toHaveBeenCalledWith(REPO, "Plants/Beds/Bed map.html"));
    });

    it("says in each row on All what a tap does", async () => {
        open({ start: "all" });
        await waitFor(() => expect(rows().length).toBeGreaterThan(3));
        expect(text(row("Bed map"))).toContain("Shows in the note");
        expect(text(row("Thyme"))).toContain("Adds a link");
        expect(screen.queryByText("A tap adds a link")).toBeNull();
    });

    it("adds only links where only a link can go", async () => {
        const { picked } = open({ start: "artifacts", linkOnly: true });
        await waitFor(() => expect(rows().length).toBeGreaterThan(1));
        expect(screen.getByText("A tap adds a link")).toBeInTheDocument();
        await fireEvent.click(row("Bed map"));
        expect(picked).toMatchObject([{ kind: "hit", embed: false }]);
    });
});

describe("the picker with words", () => {
    it("counts the hits and shows the names, the text and the folders in groups", async () => {
        open();
        await type("beds thyme");
        await waitFor(() => expect(screen.getByText("2 found")).toBeInTheDocument());
        await type("beds");
        await waitFor(() => expect(screen.getByText("By folder")).toBeInTheDocument());
        expect(screen.getByText("Names")).toBeInTheDocument();
        await type("thyme");
        await waitFor(() => expect(screen.getByText("In the text")).toBeInTheDocument());
        expect(text(row("Herb corner"))).toContain("Cut the thyme back.");
    });

    it("gives the hit of the row that is tapped", async () => {
        const { picked } = open({ start: "all" });
        await type("bed map");
        await waitFor(() => expect(screen.getByText("1 found")).toBeInTheDocument());
        await fireEvent.click(row("Bed map"));
        expect(picked).toMatchObject([
            { kind: "hit", embed: true, hit: { path: "Plants/Beds/Bed map.html" } },
        ]);
    });

    it("says that nothing was found, and offers the note in the folder of this one", async () => {
        const { picked } = open({ start: "all" });
        await type("beds saffron");
        await waitFor(() =>
            expect(screen.getByText('Nothing found for "beds saffron"')).toBeInTheDocument(),
        );
        expect(screen.getByText("0 found")).toBeInTheDocument();
        const make = screen.getByRole("button", { name: /New note "beds saffron"/ });
        expect(text(make)).toContain("in Plants / Beds");
        await fireEvent.click(make);
        expect(picked).toEqual([{ kind: "new", name: "beds saffron" }]);
    });

    it("names the notebook for a note at its top, and offers no note on artifacts", async () => {
        open({ fromPath: "Top.md" });
        await type("saffron");
        const make = await screen.findByRole("button", { name: /New note/ });
        expect(text(make)).toContain("in Sample notes");
        await fireEvent.click(screen.getByRole("button", { name: "Artifacts" }));
        expect(screen.queryByRole("button", { name: /New note/ })).toBeNull();
    });

    it("asks for 50 more at the end of the list", async () => {
        for (let number = 0; number < 60; number += 1) {
            world.api.changeOnDisk(REPO, `Tools/Rake ${number}.md`, "");
        }
        const search = vi.spyOn(world.api, "search");
        open();
        await type("rake");
        await waitFor(() => expect(rows()).toHaveLength(50));
        const list = screen.getByRole("listbox");
        const first = screen.getAllByRole("option")[0];
        list.scrollTop = 300;
        await fireEvent.scroll(list);
        await waitFor(() => expect(rows()).toHaveLength(60));
        expect(search.mock.lastCall![0].limit).toBe(100);
        expect(screen.getAllByRole("option")[0]).toBe(first);
        expect(list.scrollTop).toBe(300);
    });

    it("closes with the arrow and with Escape", async () => {
        const { closed } = open();
        await fireEvent.click(within(dialog()).getByRole("button", { name: "Back" }));
        await fireEvent.keyDown(field(), { key: "Escape" });
        expect(closed).toHaveBeenCalledTimes(2);
    });
});

describe("what the picker holds", () => {
    // Holds every answer back until the test gives it.
    function held() {
        const real = world.api.search.bind(world.api);
        const asked: SearchRequest[] = [];
        const waiting: (() => Promise<void>)[] = [];
        world.api.search = (request) => {
            asked.push(request);
            return new Promise<SearchResponse>((resolve) => {
                waiting.push(async () => resolve(await real(request)));
            });
        };
        const answer = async () => {
            await waiting.shift()!();
            await new Promise((done) => setTimeout(done));
        };
        return { asked, answer };
    }

    it("asks one question at a time, the newest one, and keeps the old list", async () => {
        const { asked, answer } = held();
        const manager = new PickerManager(world.api, REPO, FROM, "notes", "");
        await answer();
        const recent = get(manager.state).list;
        manager.type("t");
        manager.type("th");
        manager.type("thyme");
        expect(asked.map((request) => request.query)).toEqual(["", "t"]);
        await answer();
        expect(get(manager.state).list).toBe(recent);
        await answer();
        expect(asked.map((request) => request.query)).toEqual(["", "t", "thyme"]);
        expect(get(manager.state).list?.query).toBe("thyme");
        manager.cleanup();
    });

    it("asks again with Enter after a search that failed", async () => {
        const search = vi.spyOn(world.api, "search").mockRejectedValueOnce("no index");
        const manager = new PickerManager(world.api, REPO, FROM, "notes", "thyme");
        await vi.waitFor(() => expect(get(manager.state).failed).toBe(true));
        const taken = vi.fn();
        manager.enter(taken);
        await vi.waitFor(() => expect(taken).toHaveBeenCalledOnce());
        expect(search).toHaveBeenCalledTimes(2);
        manager.cleanup();
    });

    it("marks the typed words whatever their case and accents", () => {
        expect(TypedMarks.parts("Océan beds", "ocean BED")).toEqual([
            { text: "Océan", found: true },
            { text: " ", found: false },
            { text: "bed", found: true },
            { text: "s", found: false },
        ]);
    });
});

describe("the picker over a note", () => {
    it("is asked for by Link and by Artifact above the keyboard", async () => {
        render(PageHarness, {
            props: {
                services: world.services,
                phone,
                page: PhoneBottom as unknown as Component<Record<string, unknown>>,
                props: { target: { kind: "note", repoId: REPO, path: FROM }, editing: true },
            },
        });
        const asked = vi.spyOn(phone, "showPicker");
        const names = within(screen.getByRole("toolbar", { name: "Edit" }))
            .getAllByRole("button")
            .map((button) => button.getAttribute("aria-label"));
        expect(names).toEqual([
            "Link",
            "List",
            "Check box",
            "Bold",
            "Artifact",
            "Attach file",
            "Undo",
        ]);
        await fireEvent.click(screen.getByRole("button", { name: "Link" }));
        await fireEvent.click(screen.getByRole("button", { name: "Artifact" }));
        expect(asked.mock.calls).toEqual([
            [REPO, FROM, "notes"],
            [REPO, FROM, "artifacts"],
        ]);
    });

    it("Back closes it and leaves the note as it was", async () => {
        render(BarHarness, {
            props: { services: world.services, phone, repoId: REPO, path: FROM },
        });
        await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
        phone.showPicker(REPO, FROM, "notes");
        await screen.findByRole("dialog", { name: "Search" });
        await phone.back();
        await waitFor(() => expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull());
        expect(document.querySelector(".cm-content")!.textContent).toBe("See ");
    });

    it("puts the chosen link at the cursor", async () => {
        render(BarHarness, {
            props: { services: world.services, phone, repoId: REPO, path: FROM },
        });
        await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
        phone.showPicker(REPO, FROM, "notes");
        await screen.findByRole("dialog", { name: "Search" });
        await fireEvent.click(await screen.findByRole("option", { name: /Thyme/ }));
        await waitFor(() => expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull());
        expect(document.querySelector(".cm-content")!.textContent).toContain("Thyme");
    });
});
