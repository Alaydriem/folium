import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OutsideActions } from "../../js/app/files/OutsideActions";
import { AppStore } from "../../js/app/services/AppStore";
import type { QuestionState } from "../../js/app/overlay/QuestionState";
import type { EntryKind, TreeEntry } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const REPO = FakeApi.REPO_ID;

const entry = (path: string, kind: EntryKind): TreeEntry => ({
    path,
    name: path.slice(path.lastIndexOf("/") + 1),
    kind,
    modified_ms: 0,
    note_count: 0,
    ignored: false,
});

const note = entry("Pots/Clay.md", "Note");
const page = entry("Pots/map.html", "Artifact");

describe("what another program does with a file", () => {
    let world: World;
    let actions: OutsideActions;

    const question = () =>
        vi.waitFor(() => {
            const open = get(world.services.overlays.store.question);
            expect(open).not.toBeNull();
            return open as QuestionState;
        });
    const asked = () => get(world.services.overlays.store.question);
    const toast = () => document.querySelector(".folium-toast");

    beforeEach(async () => {
        await World.clear();
        const store = await AppStore.load();
        await store.delete("browser-warned");
        world = new World();
        actions = new OutsideActions(world.services);
        document.querySelector(".folium-toast")?.remove();
    });

    it("saves the open notes of the notebook before it opens the window", async () => {
        const order: string[] = [];
        world.services.flushes.register(
            () => ({ tabId: "t", repoId: REPO }),
            async () => {
                order.push("saved");
            },
        );
        const open = vi.spyOn(world.api, "openWith").mockImplementation(async () => {
            order.push("opened");
            return { kind: "Opened" };
        });

        await actions.openWith(REPO, note);

        expect(order).toEqual(["saved", "opened"]);
        expect(open).toHaveBeenCalledWith(REPO, "Pots/Clay.md");
        expect(asked()).toBeNull();
    });

    it("opens no window when a save fails", async () => {
        world.services.flushes.register(
            () => ({ tabId: "t", repoId: REPO }),
            () => Promise.reject(new Error("disk full")),
        );
        const open = vi.spyOn(world.api, "openWith");

        await actions.openWith(REPO, note);

        expect(open).not.toHaveBeenCalled();
    });

    it("warns before the first page opens in the browser, and not again", async () => {
        const open = vi.spyOn(world.api, "openExternal");
        const openWith = vi.spyOn(world.api, "openWith");
        const first = actions.openInBrowser(REPO, "page.html");
        const warning = await question();
        expect(warning.title).toBe("Open in browser");
        expect(warning.action).toBe("Open in browser");
        expect(warning.body).toBe("In your browser, this page can use the internet.");
        expect(open).not.toHaveBeenCalled();
        warning.answer(true, "");
        await first;

        await actions.openInBrowser(REPO, "page.html");
        await actions.openWith(REPO, page);

        expect(open).toHaveBeenCalledTimes(2);
        expect(openWith).toHaveBeenCalledTimes(1);
    });

    it("asks the same question for a page that opens with a program", async () => {
        const open = vi.spyOn(world.api, "openExternal");
        const openWith = vi.spyOn(world.api, "openWith");
        const refused = actions.openWith(REPO, page);
        const warning = await question();
        expect(warning.title).toBe("Open with...");
        expect(warning.action).toBe("Choose a program");
        expect(warning.body).toBe("In another program, this page can use the internet.");
        warning.answer(false, "");
        await refused;
        expect(openWith).not.toHaveBeenCalled();

        const done = actions.openWith(REPO, page);
        (await question()).answer(true, "");
        await done;
        await actions.openInBrowser(REPO, "page.html");

        expect(openWith).toHaveBeenCalledTimes(1);
        expect(open).toHaveBeenCalledTimes(1);
    });

    it("says why a program or a shortcut does not open", async () => {
        vi.spyOn(world.api, "openWith").mockResolvedValue({ kind: "ProgramRefused" });

        await actions.openWith(REPO, entry("Pots/tool.exe", "Other"));

        expect(toast()!.firstChild!.textContent!.trim()).toBe(
            "Folium does not open programs or shortcuts.",
        );
    });

    it("names the file that did not open", async () => {
        vi.spyOn(world.api, "openWith").mockRejectedValue("the file is gone");

        await actions.openWith(REPO, note);

        expect(toast()!.firstChild!.textContent!.trim()).toBe("Could not open Clay.md.");
    });
});
