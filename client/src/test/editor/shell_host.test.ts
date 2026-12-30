import { openUrl } from "@tauri-apps/plugin-opener";
import { fireEvent } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TabState } from "../../components/shell/TabState";
import { HeadingRequests } from "../../js/app/editor/HeadingRequests";
import { ShellHost } from "../../js/app/editor/ShellHost";
import { FakeApi } from "../fake_api";
import type { LinkAnswer } from "../../js/bindings";
import { World } from "../shell/world";
import { OpenNote } from "./open";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn(async () => {}) }));

const REPO = FakeApi.REPO_ID;

describe("a link to a file", () => {
    let world: World;
    let outside: ReturnType<typeof vi.spyOn>;

    const host = () =>
        new ShellHost(
            world.api,
            REPO,
            world.services.tabs,
            new HeadingRequests(),
            world.services.tree,
            world.services.arrivals,
        );
    const target = () => TabState.target(world.services.tabs.activeTab());

    beforeEach(async () => {
        await World.clear();
        world = new World();
        outside = vi.spyOn(world.api, "openExternal");
        for (const path of ["Tools/water.py", "Tools/plan.html", "Tools/leaf.png"]) {
            world.api.changeOnDisk(REPO, path, "");
        }
        world.api.changeOnDisk(REPO, "Tools/box.zip", "");
        await world.services.tree.load(REPO);
    });

    it.each([
        ["Tools/water.py", "code"],
        ["Tools/plan.html", "artifact"],
        ["Tools/leaf.png", "image"],
    ])("opens %s in Folium", async (path, kind) => {
        host().openFile(path, false);

        await vi.waitFor(() => expect(target()).toMatchObject({ kind, path }));
        expect(outside).not.toHaveBeenCalled();
    });

    it("gives a file that no screen shows to another program", () => {
        host().openFile("Tools/box.zip", false);

        expect(outside).toHaveBeenCalledWith(REPO, "Tools/box.zip");
    });

    it("takes the kind of the file list over the ending", async () => {
        const entries = await world.api.listTree(REPO);
        vi.spyOn(world.api, "listTree").mockResolvedValue(
            entries.map((one) =>
                one.path === "Tools/water.py" ? { ...one, kind: "Other" as const } : one,
            ),
        );
        await world.services.tree.load(REPO);

        host().openFile("Tools/water.py", false);

        expect(outside).toHaveBeenCalledWith(REPO, "Tools/water.py");
        expect(get(world.services.tabs.state).tabs.map(TabState.target)).not.toContainEqual(
            expect.objectContaining({ kind: "code" }),
        );
    });

    it("goes by the ending for a file that the list does not have", async () => {
        host().openFile("Tools/.old/seeds.json", false);

        await vi.waitFor(() =>
            expect(target()).toMatchObject({ kind: "code", path: "Tools/.old/seeds.json" }),
        );
    });
});

describe("a folium link in a note", () => {
    const link = "folium://notebook/Garden/f/Beds/Tomatoes.md";
    const answer: LinkAnswer = { kind: "NoFile", notebook: "Garden", name: "Tomatoes.md" };
    let world: World;

    const host = () =>
        new ShellHost(
            world.api,
            REPO,
            world.services.tabs,
            new HeadingRequests(),
            world.services.tree,
            world.services.arrivals,
        );

    beforeEach(async () => {
        await World.clear();
        world = new World();
        vi.mocked(openUrl).mockClear();
    });
    afterEach(() => OpenNote.closeAll());

    it.each([
        ["as it is", `[Bed](${link})`, link],
        [
            "with spaces between angle brackets",
            "[Bed](<folium://notebook/My Garden/f/Beds/Tomatoes.md>)",
            "folium://notebook/My Garden/f/Beds/Tomatoes.md",
        ],
        [
            "in capitals",
            "[Bed](FOLIUM://notebook/Garden/f/Bed.md)",
            "FOLIUM://notebook/Garden/f/Bed.md",
        ],
    ])("asks where it leads and hands on the answer: %s", async (_, text, asked) => {
        const found = vi.spyOn(world.api, "findLink").mockResolvedValue(answer);
        const follow = vi.fn(async (_: Promise<LinkAnswer | null>) => {});
        world.services.arrivals.set({ follow });
        const note = await OpenNote.with(`${text}\n\nlast`, { host: host() });
        note.select(note.text().length);
        const shown = () => note.editor.view.contentDOM.querySelector(".cm-link")!;
        await vi.waitFor(() => expect(shown()).not.toBeNull());

        await fireEvent.mouseDown(shown(), { button: 0 });

        await vi.waitFor(() => expect(follow).toHaveBeenCalledOnce());
        await expect(follow.mock.calls[0][0]).resolves.toEqual(answer);
        expect(found).toHaveBeenCalledExactlyOnceWith(asked);
        expect(openUrl).not.toHaveBeenCalled();
    });

    it.each(["file:///C:/seeds.txt", "ftp://example.org/x", "javascript:alert(1)"])(
        "gives %s to nothing",
        (address) => {
            const found = vi.spyOn(world.api, "findLink");

            host().openWeb(address);

            expect(openUrl).not.toHaveBeenCalled();
            expect(found).not.toHaveBeenCalled();
        },
    );
});
