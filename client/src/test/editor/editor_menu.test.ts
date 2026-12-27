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
