import { redo, undo } from "@codemirror/commands";
import { ChangeSet, Text } from "@codemirror/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MergeOutcome, MergeRequest } from "../../js/bindings";
import { MergePlace } from "../../js/app/editor/MergePlace";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";
import { NOTE, Table } from "./table_page";

// Merges as the test says, and answers only when the test lets it.
class MergeApi extends FakeApi {
    merges: MergeRequest[] = [];
    answers: (() => void)[] = [];
    // The text that each merge writes, from what was asked and what is on disk.
    results: ((mine: string, disk: string) => string)[] = [];

    override async mergeDocument(repoId: string, request: MergeRequest): Promise<MergeOutcome> {
        this.merges.push(request);
        const disk = (await this.openDocument(repoId, request.path)).text;
        const text = this.results.shift()!(request.my_text, disk);
        this.changeOnDisk(repoId, request.path, text, "Saved");
        await new Promise<void>((resolve) => this.answers.push(resolve));
        return {
            document: await this.openDocument(repoId, request.path),
            kept_beside: null,
        };
    }

    async asked(): Promise<void> {
        await vi.waitFor(() => expect(this.answers).toHaveLength(1));
    }

    answer(): void {
        this.answers.shift()!();
    }
}

const BASE = "Herbs\nMint\nSage\nThyme\nDill\n";

/** The text of the person is "Sage beds", and the disk changed other lines. */
const cases = [
    ["above", (text: string) => text.replace("Herbs", "Garden herbs\nand more")],
    ["below", (text: string) => text.replace("Dill", "Dill and fennel")],
    [
        "on both sides",
        (text: string) => text.replace("Herbs", "Garden herbs").replace("Dill\n", "Chive\nDill\n"),
    ],
    ["at the very top", (text: string) => `Spring\n${text}`],
    ["at the very end", (text: string) => `${text}Parsley\n`],
    ["by a line that went", (text: string) => text.replace("Mint\n", "")],
] as const;

async function start(api: MergeApi, base: string, disk: (text: string) => string) {
    document.body.replaceChildren();
    const note = await OpenNote.with(base, {}, api);
    api.changeOnDisk(FakeApi.REPO_ID, OpenNote.PATH, disk(base));
    return note;
}

describe("the place of a merged text", () => {
    let seed = 7;
    const below = (limit: number) => {
        seed = (seed * 48271) % 2147483647;
        return seed % limit;
    };
    const lines = () =>
        Array.from({ length: 1 + below(9) }, () => ["", "a", "b", "mint"][below(4)]).join("\n");

    it("is the merged text for any change of lines, with what was typed in it", () => {
        for (let round = 0; round < 3000; round += 1) {
            const mine = Text.of(lines().split("\n"));
            const merged = lines();
            const at = below(mine.length + 1);
            const typed = ChangeSet.of({ from: at, insert: "x" }, mine.length);
            const placed = MergePlace.of(mine, merged, ChangeSet.empty(mine.length))!;
            expect(placed.shown.apply(mine).toString()).toBe(merged);
            const kept = MergePlace.of(mine, merged, typed);
            if (!kept) continue;
            const screen = kept.shown.apply(typed.apply(mine)).toString();
            expect(kept.pending.apply(Text.of(merged.split("\n"))).toString()).toBe(screen);
            expect(screen.split("x")).toHaveLength(2);
        }
    });
});

describe("typing while a merge runs", () => {
    afterEach(() => vi.useRealTimers());

    for (const [where, disk] of cases) {
        it(`stays in its place with a change on disk ${where}`, async () => {
            for (const [at, typed] of [
                [BASE.indexOf("Sage") + 4, "Sage bedsx"],
                [BASE.indexOf("Sage"), "xSage beds"],
            ] as const) {
                const api = new MergeApi();
                const note = await start(api, BASE, disk);
                // Both changes of the person and of the disk are in the merged text.
                const merged = disk(BASE).replace("Sage", "Sage beds");
                api.results.push(() => merged);
                note.select(BASE.indexOf("Sage") + 4);
                note.type(" beds");
                const saved = note.editor.flush();
                await api.asked();
                note.select(at === BASE.indexOf("Sage") ? at : at + 5);
                note.type("x");
                api.answer();
                await saved;
                expect(note.text()).toBe(merged.replace("Sage beds", typed));
                await note.editor.flush();
                expect(await note.onDisk()).toBe(note.text());
                undo(note.editor.view);
                expect(note.text()).not.toContain("x");
                expect(note.text()).toContain(disk(BASE).includes("Spring") ? "Spring" : "Sage");
                redo(note.editor.view);
                expect(note.text()).toBe(merged.replace("Sage beds", typed));
            }
        });
    }

    it("stays at the start of the first line when lines come above it", async () => {
        const api = new MergeApi();
        const disk = (text: string) => `Spring\n${text}`;
        const note = await start(api, BASE, disk);
        api.results.push(() => disk(BASE).replace("Sage", "Sage beds"));
        note.select(BASE.indexOf("Sage") + 4);
        note.type(" beds");
        const saved = note.editor.flush();
        await api.asked();
        note.select(0);
        note.type("My ");
        api.answer();
        await saved;
        expect(note.text()).toBe(
            disk(BASE).replace("Sage", "Sage beds").replace("Herbs", "My Herbs"),
        );
    });

    it("stays in its cell with changes on disk above and below", async () => {
        const api = new MergeApi();
        const table = await Table.with(NOTE, {}, api);
        const disk = (text: string) => text.replace("Beds", "Our beds").replace("End", "The end");
        api.changeOnDisk(FakeApi.REPO_ID, OpenNote.PATH, disk(NOTE));
        api.results.push((mine) => disk(mine));
        table.click(1, 0);
        table.write("Beans");
        const saved = table.note.editor.flush();
        await api.asked();
        table.write("Beansx");
        api.answer();
        await saved;
        const wanted = disk(NOTE).replace("Bean", "Beansx");
        expect(table.text()).toBe(wanted);
        expect(table.at()).toEqual([1, 0]);
        expect(table.field!.value).toBe("Beansx");
        await table.note.editor.flush();
        expect(await table.note.onDisk()).toBe(wanted);
        undo(table.note.editor.view);
        expect(table.text()).toBe(disk(NOTE));
    });

    it("keeps the typed line and merges again when the disk changed that line", async () => {
        const api = new MergeApi();
        const disk = (text: string) => text.replace("Thyme", "Lemon thyme");
        const note = await start(api, BASE, disk);
        const merged = disk(BASE).replace("Sage", "Sage beds");
        api.results.push(() => merged);
        // A conflict: the note keeps the text of the person, and the other one goes beside it.
        api.results.push((mine) => mine);
        note.select(BASE.indexOf("Sage") + 4);
        note.type(" beds");
        const saved = note.editor.flush();
        await api.asked();
        const mine = BASE.replace("Sage", "Sage beds").replace("Thyme", "Thymex");
        note.select(note.text().indexOf("Thyme") + 5);
        note.type("x");
        vi.useFakeTimers();
        api.answer();
        await saved;
        expect(note.text()).toBe(mine);
        await vi.advanceTimersByTimeAsync(1001);
        vi.useRealTimers();
        await api.asked();
        // The second merge starts from the text that was sent, so no change of the disk is lost.
        expect(api.merges[1]).toMatchObject({
            base_text: BASE.replace("Sage", "Sage beds"),
            my_text: mine,
        });
        api.answer();
        await note.editor.flush();
        expect(note.text()).toBe(mine);
        expect(await note.onDisk()).toBe(mine);
    });
});
