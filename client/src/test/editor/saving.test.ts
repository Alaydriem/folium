import { afterEach, describe, expect, it, vi } from "vitest";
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

describe("saving while a person types without a rest", () => {
    afterEach(() => vi.useRealTimers());

    // The time of each save and each merge, from the first key.
    async function start(text = "Herbs\nMint\n") {
        const note = await OpenNote.with(text);
        const saves: number[] = [];
        const save = note.api.saveDocument.bind(note.api);
        note.api.saveDocument = (repo, request) => {
            saves.push(Date.now());
            return save(repo, request);
        };
        note.select(note.text().indexOf("Mint") + 4);
        vi.useFakeTimers({ now: 0 });
        return { note, saves };
    }

    async function type(note: OpenNote, every: number, during: number) {
        let keys = 0;
        for (let at = 0; at < during; at += every) {
            note.type("x");
            keys += 1;
            await vi.advanceTimersByTimeAsync(every);
        }
        return "x".repeat(keys);
    }

    const gaps = (times: number[], end: number) =>
        [0, ...times, end].slice(1).map((time, at) => time - [0, ...times][at]);

    it.each([300, 900])("saves at least each 6 s with a key each %i ms", async (every) => {
        const { note, saves } = await start();
        const typed = await type(note, every, 30_000);
        expect(Math.max(...gaps(saves, Date.now()))).toBeLessThanOrEqual(6000);
        await vi.advanceTimersByTimeAsync(1001);
        expect(await note.onDisk()).toBe(`Herbs\nMint${typed}\n`);
    });

    it("saves once, after the rest, for a short burst", async () => {
        const { note, saves } = await start();
        await type(note, 300, 2000);
        expect(saves).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(saves).toHaveLength(1);
    });

    it("starts no second save while one runs", async () => {
        const { note } = await start();
        const save = note.api.saveDocument.bind(note.api);
        let running = 0;
        let most = 0;
        note.api.saveDocument = async (repo, request) => {
            running += 1;
            most = Math.max(most, running);
            await new Promise((done) => setTimeout(done, 8000));
            running -= 1;
            return save(repo, request);
        };
        const typed = await type(note, 300, 30_000);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(most).toBe(1);
        expect(await note.onDisk()).toBe(`Herbs\nMint${typed}\n`);
    });

    it.each([
        ["another line", "Herbs", "Garden herbs"],
        ["the typed line", "Mint", "Spearmint"],
    ])("ends a merge within the limit, with a change on %s", async (_, old, next) => {
        const { note } = await start();
        const disk = (text: string) => text.replace(old, next);
        note.api.changeOnDisk(FakeApi.REPO_ID, OpenNote.PATH, disk("Herbs\nMint\n"));
        const merged: number[] = [];
        let beside = "";
        note.api.mergeDocument = async (repo, request) => {
            const there = (await note.api.openDocument(repo, request.path)).text;
            // Both changed the typed line: the note keeps the text of the person.
            const clash = old === "Mint";
            if (clash && merged.length > 0) beside = there;
            const text = clash && merged.length > 0 ? request.my_text : disk(request.my_text);
            note.api.changeOnDisk(repo, request.path, text, "Saved");
            await new Promise((done) => setTimeout(done, 700));
            merged.push(Date.now());
            return { document: await note.api.openDocument(repo, request.path), kept_beside: null };
        };
        const typed = await type(note, 300, 20_000);
        expect(merged[0]).toBeLessThanOrEqual(6000);
        if (old === "Mint") expect(merged[1]).toBeLessThanOrEqual(12_000);
        await vi.advanceTimersByTimeAsync(10_000);
        const wanted = old === "Mint" ? `Herbs\nMint${typed}\n` : disk(`Herbs\nMint${typed}\n`);
        expect(note.text()).toBe(wanted);
        expect(await note.onDisk()).toBe(wanted);
        if (old === "Mint") expect(beside).toContain("Spearmint");
    });
});
