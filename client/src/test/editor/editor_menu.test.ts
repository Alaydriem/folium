import { undo } from "@codemirror/commands";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PasteHandler } from "../../js/app/editor/PasteHandler";
import { FilePicker } from "../../js/app/files/FilePicker";
import { Menu } from "../../js/app/overlay/Menu";
import type { Overlays } from "../../js/app/overlay/Overlays";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";

describe("move to a new note", () => {
    const TEXT = "Rake\n\nMint bed\n\nHose";
    const NEWER = `Sage\n\n${TEXT}`;
    let said: string[];
    let duringQuestion: () => Promise<void>;

    beforeEach(() => {
        said = [];
        duringQuestion = async () => {};
    });

    async function open(text: string, words: string): Promise<OpenNote> {
        const ask = async () => {
            await duringQuestion();
            return "Beds";
        };
        const show = (message: string) => void said.push(message);
        const overlays = { prompt: { ask }, toast: { show } } as unknown as Overlays;
        const note = await OpenNote.with(text, { overlays });
        const at = text.indexOf(words);
        note.select(at, at + words.length);
        return note;
    }

    async function sync(note: OpenNote): Promise<void> {
        note.api.changeOnDisk(FakeApi.REPO_ID, OpenNote.PATH, NEWER);
        await note.editor.changedOnDisk([OpenNote.PATH], "Outside");
        expect(note.text()).toBe(NEWER);
    }

    const made = async (note: OpenNote) =>
        (await note.api.openDocument(FakeApi.REPO_ID, "Beds.md")).text;

    it("moves words with their hidden marks, and Undo gives them back", async () => {
        const text = "water **mint** now";
        const note = await open(text, "mint");
        await note.editor.menu!.moveOut(note.editor.view);
        expect(note.text()).toBe("water [[Beds]] now");
        expect(await made(note)).toBe("**mint**");
        expect(said).toEqual([]);
        undo(note.editor.view);
        expect(note.text()).toBe(text);
    });

    it("moves nothing when a sync changes the note above while the question is open", async () => {
        const note = await open(TEXT, "Mint bed");
        const create = vi.spyOn(note.api, "createNote");
        duringQuestion = () => sync(note);
        await note.editor.menu!.moveOut(note.editor.view);
        expect(note.text()).toBe(NEWER);
        expect(create).not.toHaveBeenCalled();
        expect(said).toEqual(["The note changed, so nothing was moved."]);
    });

    it("says so, and keeps the text, when the new note cannot be made", async () => {
        const note = await open(TEXT, "Mint bed");
        vi.spyOn(note.api, "createNote").mockRejectedValue("the disk is full");
        await note.editor.menu!.moveOut(note.editor.view);
        expect(note.text()).toBe(TEXT);
        expect(said).toEqual(["The note was not made. Try again."]);
    });

    it("leaves the text in both notes when a sync comes while the new note is saved", async () => {
        const note = await open(TEXT, "Mint bed");
        const save = note.api.saveDocument.bind(note.api);
        vi.spyOn(note.api, "saveDocument").mockImplementationOnce(async (repoId, request) => {
            const outcome = await save(repoId, request);
            await sync(note);
            return outcome;
        });
        await note.editor.menu!.moveOut(note.editor.view);
        expect(note.text()).toBe(NEWER);
        expect(await made(note)).toBe("Mint bed");
        expect(said).toEqual(["The note changed, so the text is now in both notes."]);
    });
});

describe("files in the menu of the text", () => {
    const items = ({ editor }: OpenNote) =>
        editor.menu!.textEntries(editor.view).filter(Menu.isItem);
    const item = (note: OpenNote, label: string) =>
        items(note).find((entry) => entry.label === label);

    const pick = (note: OpenNote, label: string) => {
        const entry = item(note, label)!;
        entry.pick!(entry);
    };

    afterEach(() => vi.restoreAllMocks());

    it("puts a chosen file at the cursor, and after chosen words", async () => {
        const chosen = vi.spyOn(FilePicker, "pick");
        chosen.mockImplementation(async () => [new File(["x"], "plan.pdf")]);
        const note = await OpenNote.with("Rake the beds");
        // The page of the test tells of a new selection at once, and the editor cannot take that.
        vi.spyOn(note.editor.view, "focus").mockImplementation(() => {});

        note.select(5);
        pick(note, "Attach file...");
        await vi.waitFor(() =>
            expect(note.text()).toBe("Rake [plan.pdf](.attachments/Sample.md/plan.pdf)the beds"),
        );

        note.select(0, 4);
        chosen.mockImplementation(async () => [new File(["x"], "list.pdf")]);
        pick(note, "Attach file...");
        await vi.waitFor(() =>
            expect(note.text()).toBe(
                "Rake[list.pdf](.attachments/Sample.md/list.pdf) [plan.pdf](.attachments/Sample.md/plan.pdf)the beds",
            ),
        );
    });

    it("reads all of the clipboard for Paste", async () => {
        const read = vi.spyOn(PasteHandler.prototype, "fromClipboard").mockResolvedValue();
        const note = await OpenNote.with("Rake the beds");

        pick(note, "Paste");

        expect(read).toHaveBeenCalledExactlyOnceWith(note.editor.view);
    });

    it("adds nothing to a note that is read only", async () => {
        const api = new FakeApi();
        const open = api.openDocument.bind(api);
        api.openDocument = async (repo, path) => ({
            ...(await open(repo, path)),
            read_only: "This note cannot be changed.",
        });
        const note = await OpenNote.with("Rake the beds", {}, api);

        expect(item(note, "Attach file...")).toBeUndefined();
        expect(item(note, "Paste")!.disabled).toBe(true);
    });
});

describe("the entries that insert with the picker", () => {
    const entry = (note: OpenNote, label: string) =>
        note.editor
            .menu!.textEntries(note.editor.view)
            .filter(Menu.isItem)
            .find((item) => item.label === label);

    async function open(text: string, api = new FakeApi()) {
        const openPicker = vi.fn();
        const note = await OpenNote.with(text, { openPicker }, api);
        return { note, openPicker };
    }

    it("open it on all and on the artifacts, and name their keys", async () => {
        const { note, openPicker } = await open("Rake the beds");
        const link = entry(note, "Insert a link...")!;
        expect(link.hint).toBe("Ctrl Shift L");
        link.pick!(link);
        const artifact = entry(note, "Insert an artifact...")!;
        expect(artifact.hint).toBe("Ctrl Shift A");
        artifact.pick!(artifact);
        expect(openPicker.mock.calls).toEqual([["all"], ["artifacts"]]);
    });

    it("are not there in a note that is read only", async () => {
        const api = new FakeApi();
        const opened = api.openDocument.bind(api);
        api.openDocument = async (repo, path) => ({
            ...(await opened(repo, path)),
            read_only: "This note cannot be changed.",
        });
        const { note } = await open("Rake the beds", api);
        expect(entry(note, "Insert a link...")).toBeUndefined();
        expect(entry(note, "Insert an artifact...")).toBeUndefined();
    });

    it("are off for a table, as the other link entry is", async () => {
        const text = "Rake\n\n| Bed | Sown |\n| --- | --- |\n| Mint | May |\n";
        const { note, openPicker } = await open(text);
        note.select(0, text.length);
        expect(entry(note, "Make a link")!.disabled).toBe(true);
        expect(entry(note, "Insert a link...")!.disabled).toBe(true);
        expect(entry(note, "Insert an artifact...")!.disabled).toBe(true);
        note.key("L", { keyCode: 76, ctrlKey: true, shiftKey: true });
        expect(openPicker).not.toHaveBeenCalled();
    });
});

describe("the menu after a touch", () => {
    const pointer = (note: OpenNote, type: string, pointerType: string) => {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true });
        note.editor.view.contentDOM.dispatchEvent(Object.assign(event, { pointerType }));
        return event;
    };

    async function open(): Promise<{ note: OpenNote; opened: ReturnType<typeof vi.fn> }> {
        const opened = vi.fn(() => 1);
        const overlays = { contextMenu: { open: opened } } as unknown as Overlays;
        const note = await OpenNote.with("Water the mint daily.", { overlays });
        vi.spyOn(note.editor.view, "posAtCoords").mockReturnValue(10);
        note.select(10, 14);
        return { note, opened };
    }

    // Android asks for a menu as a mouse would when a finger lets go of a selection handle. The
    // handle is not of the page, so no press comes before it.
    it("stays away when a selection handle asks for it", async () => {
        const { note, opened } = await open();
        pointer(note, "pointerdown", "touch");
        const asked = pointer(note, "contextmenu", "mouse");
        expect(opened).not.toHaveBeenCalled();
        expect(asked.defaultPrevented).toBe(false);
    });

    it("opens for a mouse, also after a touch", async () => {
        const { note, opened } = await open();
        pointer(note, "pointerdown", "touch");
        pointer(note, "pointerdown", "mouse");
        pointer(note, "contextmenu", "mouse");
        expect(opened).toHaveBeenCalledTimes(1);
    });
});
