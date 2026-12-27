import { EditorView } from "@codemirror/view";
import { render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotePanelChoice } from "../../js/app/editor/NotePanelChoice";
import { PasteHandler } from "../../js/app/editor/PasteHandler";
import { DropGuard } from "../../js/app/files/DropGuard";
import { TreeDrag } from "../../js/app/files/TreeDrag";
import type { EntryKind } from "../../js/bindings";
import { FakeDrop } from "../app/files/fake_drop";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import { OpenNote } from "./open";
import ScreenHarness from "./ScreenHarness.svelte";

const REPO = FakeApi.REPO_ID;
const TEXT = "one two\nthree";

function send(target: Element, type: string, dataTransfer: unknown, x = 100, y = 150): Event {
    const event = new Event(type, { bubbles: true, cancelable: true });
    for (const [key, value] of Object.entries({
        dataTransfer,
        clientX: x,
        clientY: y,
        relatedTarget: null,
    })) {
        Object.defineProperty(event, key, { value });
    }
    target.dispatchEvent(event);
    return event;
}

function drag(path: string, kind: EntryKind, repoId = REPO): object {
    TreeDrag.shared.start(repoId, { path, kind } as never);
    return { types: ["application/x-folium-path"], files: [], getData: () => "" };
}

// The text lies from 100 to 200, from both sides. The pointer is at this place of the text.
function layOut(at: number): void {
    vi.spyOn(EditorView.prototype, "posAtCoords").mockReturnValue(at);
    const own = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
        this: Element,
    ) {
        if (!this.classList.contains("cm-content")) return own.call(this);
        return new DOMRect(100, 100, 100, 100);
    });
}

afterEach(() => {
    TreeDrag.shared.end();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("the place of a drop on a note", () => {
    const place = async (x: number, y: number) => {
        layOut(1);
        const note = await OpenNote.with(TEXT);
        const event = { clientX: x, clientY: y } as DragEvent;
        return note.editor.drop!.place(event);
    };

    it("is above the text, below it, or where the pointer is", async () => {
        expect(await place(150, 50)).toBe("start");
        expect(await place(150, 250)).toBe("end");
        expect(await place(150, 150)).toEqual({ from: 1, to: 1 });
    });

    it("is the line at that height when the pointer is beside the text", async () => {
        const end = "one two".length;
        const line = { from: end, to: end, ownLine: true };
        expect(await place(20, 150)).toEqual(line);
        expect(await place(500, 150)).toEqual(line);
    });
});

describe("the page of a note", () => {
    let world: World;
    const path = "Garden/Slips.md";

    const page = () => document.querySelector(".page")!;
    const text = () => page().querySelector(".cm-content")!;
    const lit = () => page().hasAttribute("data-drop-target");
    const files = async () => (await world.api.listTree(REPO)).map((entry) => entry.path);
    const saved = async () => {
        await world.services.flushes.flushRepo(REPO);
        return (await world.api.openDocument(REPO, path)).text;
    };
    const show = async () => {
        render(ScreenHarness, { services: world.services, repoId: REPO, path });
        await waitFor(() => {
            expect(page()?.querySelector(".cm-content")).toHaveTextContent("three");
        });
    };

    beforeEach(async () => {
        await World.clear();
        await NotePanelChoice.shared.setOpen(false);
        world = new World();
        world.api.changeOnDisk(REPO, path, TEXT);
        world.api.changeOnDisk(REPO, "Garden/leaf.png", "leaf");
        world.api.changeOnDisk(REPO, "Garden/plan.html", "plan");
        await world.services.repos.start();
        await world.services.tree.load(REPO);
        layOut(1);
        // The page of the test tells of a new selection at once, and the editor cannot take that.
        vi.spyOn(EditorView.prototype, "focus").mockImplementation(() => {});
    });

    it("lights up while a file is over it, and goes dark when the file leaves", async () => {
        await show();
        const { data } = new FakeDrop(FakeDrop.file("new.png"));

        expect(send(text(), "dragover", data).defaultPrevented).toBe(true);
        await waitFor(() => expect(lit()).toBe(true));
        send(page(), "dragleave", data);
        await waitFor(() => expect(lit()).toBe(false));
    });

    it("goes dark when the drag ends and no event tells the page", async () => {
        await show();
        const detach = DropGuard.attach(window);
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const { data } = new FakeDrop(FakeDrop.file("new.png"));
        send(page(), "dragover", data, 20);
        await tick();
        expect(lit()).toBe(true);
        expect(page().querySelector(".drop-line")).not.toBeNull();

        vi.advanceTimersByTime(1000);
        await tick();

        expect(lit()).toBe(false);
        expect(page().querySelector(".drop-line")).toBeNull();
        detach();
    });

    it("puts a file that is dropped on the title above the text", async () => {
        await show();
        const { data } = new FakeDrop(FakeDrop.file("new.png"));

        send(screen.getByRole("heading", { level: 1 }), "drop", data, 150, 50);

        await waitFor(async () =>
            expect(await saved()).toBe(`![new](.attachments/Slips.md/new.png)\n${TEXT}`),
        );
    });

    it("adds one link, and no text of the file, for a drop in the text", async () => {
        await show();
        const { data } = new FakeDrop(FakeDrop.file("new.png", "the bytes"));

        send(text(), "drop", data, 150);

        // The editor alone would read the file and type its text. This reader starts after that
        // one, so it ends after it too.
        await new Promise<void>((done) => {
            const reader = new FileReader();
            reader.onload = () => done();
            reader.readAsText(new File(["the bytes"], "new.png"));
        });
        await waitFor(async () =>
            expect(await saved()).toContain("![new](.attachments/Slips.md/new.png)"),
        );
        expect(await saved()).toBe("one two\n![new](.attachments/Slips.md/new.png)\nthree");
    });

    it("puts any file that is dropped beside the text on a line of its own", async () => {
        await show();
        const { data } = new FakeDrop(FakeDrop.file("order.pdf"));

        send(page(), "drop", data, 20);

        await waitFor(async () =>
            expect(await saved()).toBe(
                "one two\n[order.pdf](.attachments/Slips.md/order.pdf)\nthree",
            ),
        );
    });

    it("leaves no cursor behind after a drop on a picture", async () => {
        world.api.changeOnDisk(REPO, path, "one two\n[[leaf.png]]\nthree");
        await show();
        const picture = await waitFor(() => {
            const found = page().querySelector(".cm-embed");
            expect(found).not.toBeNull();
            return found!;
        });
        const { data } = new FakeDrop(FakeDrop.file("new.png"));
        send(page().querySelector(".cm-line")!, "dragover", data);
        expect(document.querySelector(".cm-dropCursor")).not.toBeNull();

        send(picture, "drop", data);

        expect(document.querySelector(".cm-dropCursor")).toBeNull();
    });

    it("links a row of the list and makes no copy", async () => {
        await show();
        const before = await files();
        const cases: [string, EntryKind, string][] = [
            ["Garden/leaf.png", "Image", "one two\n[[leaf.png]]\nthree"],
            ["Garden/plan.html", "Artifact", "one two\n[[plan.html]]\n[[leaf.png]]\nthree"],
            ["Garden/Soil.md", "Note", "o[[Soil]]ne two\n[[plan.html]]\n[[leaf.png]]\nthree"],
        ];
        const detach = DropGuard.attach(window);
        for (const [row, kind, wanted] of cases) {
            const data = drag(row, kind);
            send(text(), "dragover", data, 150);
            send(text(), "drop", data, 150);
            await waitFor(async () => expect(await saved()).toBe(wanted));
        }
        detach();
        expect(await files()).toEqual(before);
    });

    it("takes no folder and no row of another repo", async () => {
        const link = vi.spyOn(world.api, "linkTo");
        await show();
        for (const data of [
            () => drag("Garden", "Folder"),
            () => drag("Garden/leaf.png", "Image", "other"),
        ]) {
            const dragged = data();
            send(text(), "dragover", dragged);
            await waitFor(() => expect(page()).toHaveClass("refusing"));
            expect(lit()).toBe(false);
            send(text(), "drop", dragged);
            await waitFor(() => expect(page()).not.toHaveClass("refusing"));
        }
        expect(link).not.toHaveBeenCalled();
        expect(await saved()).toBe(TEXT);
    });

    it("takes nothing when the note is read only", async () => {
        const open = world.api.openDocument.bind(world.api);
        world.api.openDocument = async (repo, note) => ({
            ...(await open(repo, note)),
            read_only: "This note cannot be changed.",
        });
        await show();
        const add = vi.spyOn(PasteHandler.prototype, "attach").mockResolvedValue();
        const { data } = new FakeDrop(FakeDrop.file("new.png"));

        send(text(), "dragover", data);
        await waitFor(() => expect(page()).toHaveClass("refusing"));
        expect(lit()).toBe(false);
        send(text(), "drop", data);

        expect(add).not.toHaveBeenCalled();
        expect(text()).toHaveTextContent("one two");
    });

    it("sends a folder to the file list", async () => {
        const toast = vi.spyOn(world.services.overlays.toast, "show").mockImplementation(() => {});
        await show();
        const before = await files();
        const site = FakeDrop.folder("Site", [FakeDrop.file("index.html")]);

        send(text(), "drop", new FakeDrop(site).data);

        expect(toast).toHaveBeenCalledExactlyOnceWith("Drop a folder on the file list.");
        expect(await saved()).toBe(TEXT);
        expect(await files()).toEqual(before);
    });

    it("leaves the drag of chosen text to the editor", async () => {
        // A row whose drag ended with no word of it.
        drag("Garden/leaf.png", "Image");
        vi.spyOn(EditorView.prototype, "posAtCoords").mockReturnValue("one two\nth".length);
        await show();
        const view = EditorView.findFromDOM(text() as HTMLElement)!;
        view.dispatch({ selection: { anchor: 0, head: 4 } });
        const held: Record<string, string> = {};
        const data = {
            types: ["text/plain"],
            files: [],
            setData: (type: string, value: string) => (held[type] = value),
            getData: (type: string) => held[type] ?? "",
        };

        send(text(), "dragstart", data);
        send(text(), "dragover", data);
        expect(lit()).toBe(false);
        send(text(), "drop", data);

        expect(await saved()).toBe("two\nthone ree");
    });
});
