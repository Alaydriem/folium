import { describe, expect, it, vi } from "vitest";
import type { MergeRequest, SaveOutcome, SaveRequest } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";

class Random {
    constructor(private seed: number) {}

    below(limit: number): number {
        this.seed = (this.seed * 48271) % 2147483647;
        return this.seed % limit;
    }
}

// Answers a save only when the test says so.
class SlowApi extends FakeApi {
    waiting: (() => void)[] = [];
    saves: SaveRequest[] = [];
    merges: MergeRequest[] = [];

    override async saveDocument(repoId: string, request: SaveRequest): Promise<SaveOutcome> {
        this.saves.push(request);
        await new Promise<void>((resolve) => this.waiting.push(resolve));
        return super.saveDocument(repoId, request);
    }

    override mergeDocument(repoId: string, request: MergeRequest) {
        this.merges.push(request);
        return super.mergeDocument(repoId, request);
    }
}

describe("saving", () => {
    it("edits_replay_to_the_same_text", async () => {
        const note = await OpenNote.with("# Jars\n\nTwo **small** jars 🫙 and one lid.\n");
        const random = new Random(7);
        const pieces = ["a", " ", "\n", "é", "🫙", "word ", "", "[[", "x"];
        for (let round = 0; round < 1000; round += 1) {
            const length = note.editor.view.state.doc.length;
            const from = random.below(length + 1);
            const to = Math.min(length, from + (random.below(4) === 0 ? random.below(6) : 0));
            note.editor.view.dispatch({
                changes: { from, to, insert: pieces[random.below(pieces.length)] },
            });
            if (random.below(100) === 0) await note.editor.flush();
        }
        await note.editor.flush();
        expect(await note.onDisk()).toBe(note.text());
    });

    it("saves by itself 1 s after the last key", async () => {
        const note = await OpenNote.with("one\n");
        vi.useFakeTimers();
        note.select(3);
        note.type(" two");
        await vi.advanceTimersByTimeAsync(999);
        expect(await note.onDisk()).toBe("one\n");
        await vi.advanceTimersByTimeAsync(2);
        expect(await note.onDisk()).toBe("one two\n");
        vi.useRealTimers();
    });

    it("two_quick_saves_are_not_a_conflict", async () => {
        const api = new SlowApi();
        const note = await OpenNote.with("start\n", {}, api);
        note.select(5);
        note.type(" one");
        const first = note.editor.flush();
        await vi.waitFor(() => expect(api.waiting).toHaveLength(1));
        note.type(" two");
        const second = note.editor.flush();
        // The second save does not start while the first has no answer.
        await Promise.resolve();
        expect(api.saves).toHaveLength(1);
        api.waiting.shift()!();
        await first;
        await vi.waitFor(() => expect(api.waiting).toHaveLength(1));
        api.waiting.shift()!();
        await second;
        expect(await note.onDisk()).toBe("start one two\n");
        expect(api.saves[1].base_version).not.toBe(api.saves[0].base_version);
        expect(api.merges).toHaveLength(0);
    });

    it("merges a change from outside with the line end and mark of the note", async () => {
        const api = new SlowApi();
        const open = api.openDocument.bind(api);
        api.openDocument = async (repo, path) => ({
            ...(await open(repo, path)),
            line_end: "CrLf",
            bom: true,
        });
        const note = await OpenNote.with("start\n", {}, api);
        api.changeOnDisk(FakeApi.REPO_ID, OpenNote.PATH, "other\n");
        note.select(5);
        note.type(" mine");
        const saved = note.editor.flush();
        await vi.waitFor(() => expect(api.waiting).toHaveLength(1));
        api.waiting.shift()!();
        await saved;
        expect(api.merges[0]).toMatchObject({
            base_text: "start\n",
            my_text: "start mine\n",
            line_end: "CrLf",
            bom: true,
        });
        expect(note.text()).toBe("start mine\n");
    });

    it("keeps undo over a save, and takes a new version from disk without saving it back", async () => {
        const note = await OpenNote.with("one\n");
        note.select(3);
        note.type(" two");
        await note.editor.flush();
        note.api.changeOnDisk(FakeApi.REPO_ID, OpenNote.PATH, "zero\none two\n");
        await note.editor.changedOnDisk([OpenNote.PATH], "Outside");
        expect(note.text()).toBe("zero\none two\n");
        note.key("z", { ctrlKey: true });
        expect(note.text()).toBe("zero\none\n");
    });

    it("keeps the edits when a save fails, and sends them again", async () => {
        const note = await OpenNote.with("one\n");
        const save = note.api.saveDocument.bind(note.api);
        note.api.saveDocument = async () => {
            throw "disk full";
        };
        note.select(3);
        note.type(" two");
        await expect(note.editor.flush()).rejects.toBe("disk full");
        note.api.saveDocument = save;
        note.type(" three");
        await note.editor.flush();
        expect(await note.onDisk()).toBe("one two three\n");
    });

    it("brings back a note that went away while words waited, and says so", async () => {
        const restored = vi.fn();
        const note = await OpenNote.with("one\n", { restored });
        note.select(3);
        note.type(" two");
        await note.api.deleteEntry(FakeApi.REPO_ID, OpenNote.PATH);
        await note.editor.flush();
        expect(await note.onDisk()).toBe("one two\n");
        expect(note.text()).toBe("one two\n");
        expect(restored).toHaveBeenCalledTimes(1);
        note.type(" three");
        await note.editor.flush();
        expect(await note.onDisk()).toBe("one two three\n");
        expect(restored).toHaveBeenCalledTimes(1);
    });

    it("does not bring back a note that went away when nothing was typed", async () => {
        const note = await OpenNote.with("one\n");
        await note.api.deleteEntry(FakeApi.REPO_ID, OpenNote.PATH);
        await note.editor.flush();
        await expect(note.onDisk()).rejects.toBe("there is no such file");
    });

    it("gives the text away when the last save of a closed note fails", async () => {
        const lost = vi.fn();
        const note = await OpenNote.with("one\n", { lost });
        note.api.saveDocument = async () => {
            throw "disk full";
        };
        note.select(3);
        note.type(" two");
        await note.editor.destroy();
        expect(lost).toHaveBeenCalledExactlyOnceWith("one two\n");
    });

    it("large note opens", async () => {
        const line = "A plain line with **bold** words and a [[Tomatoes]] link.\n\n";
        const text = line.repeat(Math.ceil(10_000_000 / line.length));
        const started = performance.now();
        const note = await OpenNote.with(text);
        expect(performance.now() - started).toBeLessThan(3000);
        expect(note.editor.view.state.doc.length).toBe(text.length);
    });
});
