import { undo, undoDepth } from "@codemirror/commands";
import { describe, expect, it, vi } from "vitest";
import { ParsedState } from "../../js/app/editor/ParsedState";
import { EditorMenu } from "../../js/app/editor/EditorMenu";
import { EmbedPlace } from "../../js/app/editor/EmbedPlace";
import { InlineFormat } from "../../js/app/editor/InlineFormat";
import { LineStyle } from "../../js/app/editor/LineStyle";
import { LinkAt } from "../../js/app/editor/LinkAt";
import { LinkFormat } from "../../js/app/editor/LinkFormat";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";
import { SlowClock } from "./slow_clock";
import { NOTE, TABLE, Table } from "./table_page";

// Longer than the first step of the parser, which is all that it has read when the note opens.
const ABOVE = "Intro\n\n";

const open = (text: string, options = {}) =>
    SlowClock.run(() => OpenNote.with(ABOVE + text, options));

const at = (note: OpenNote, words: string, offset = 0) => note.text().indexOf(words) + offset;

const choose = (note: OpenNote, words: string) =>
    note.select(at(note, words), at(note, words, words.length));

// A copy or a cut as the browser asks for it.
function clip(note: OpenNote, type: "copy" | "cut"): string | undefined {
    let written: string | undefined;
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
        value: { setData: (_: string, text: string) => (written = text), getData: () => "" },
    });
    note.editor.view.contentDOM.dispatchEvent(event);
    return written;
}

describe("a note that the parser has not read to the end", () => {
    it("knows a check box", async () => {
        const note = await open("- [ ] Water");
        choose(note, "Water");
        expect(LineStyle.of(note.editor.view.state)).toBe("check");
    });

    it("gives no line style inside a block of code", async () => {
        const note = await open("```\nWater\n```");
        choose(note, "Water");
        expect(LineStyle.can(note.editor.view.state)).toBe(false);
    });

    it("gives no bold inside a block of code", async () => {
        const note = await open("```\nWater\n```");
        choose(note, "Water");
        expect(InlineFormat.can(note.editor.view.state, "bold")).toBe(false);
    });

    it("puts no block of code around half of another one", async () => {
        const note = await open("Mint\n\n```\nWater\n\nBasil\n```");
        note.select(at(note, "Mint"), at(note, "Water", 5));
        expect(InlineFormat.can(note.editor.view.state, "code")).toBe(false);
    });

    it("makes no link inside code", async () => {
        const note = await open("`Water`");
        choose(note, "Water");
        expect(LinkFormat.can(note.editor.view.state)).toBe(false);
    });

    it("finds a link", async () => {
        const note = await open("[Herbs](Herbs.md)");
        expect(LinkAt.find(note.editor.view.state, at(note, "Herbs", 1))?.label).toBe("Herbs");
    });

    it("removes the mark of a list with one Backspace", async () => {
        const note = await open("- Water");
        note.select(at(note, "Water"));
        note.key("Backspace");
        expect(note.text()).toBe(`${ABOVE}Water`);
    });

    it("deletes the letter before a hidden mark, not the mark", async () => {
        const note = await open("**Water** mint");
        note.select(at(note, " mint"));
        note.key("Backspace");
        expect(note.text()).toBe(`${ABOVE}**Wate** mint`);
    });

    it("copies the marks of the chosen words", async () => {
        const note = await open("**Water** mint");
        choose(note, "Water");
        expect(clip(note, "copy")).toBe("**Water**");
    });

    it("opens no picker of links in a block of code", async () => {
        const picker = vi.fn();
        const note = await open("```\nx\n```", { picker });
        note.select(at(note, "x", 1));
        await SlowClock.run(() => note.type("[["));
        await new Promise((resolve) => setTimeout(resolve));
        expect(picker).not.toHaveBeenCalled();
    });

    it("draws no picture under an embed in a block of code", async () => {
        const note = await open("```\n![[leaf.png]]\n```");
        expect(note.editor.view.contentDOM.querySelector(".cm-embed")).toBeNull();
    });

    it("keeps the line of an embed in a block of code on Delete", async () => {
        const note = await open("```\n![[leaf.png]]\n```");
        choose(note, "![[leaf.png]]");
        note.key("Delete");
        expect(note.text()).toBe(`${ABOVE}\`\`\`\n\n\`\`\``);
    });
});

// The keys and the paste of the Markdown language read the tree that the view holds.
describe("the keys of the language on a note that is not read to the end", () => {
    // What a key does right after a typed letter, against the same where the parser keeps up.
    async function same(text: string, typed: string, key: string): Promise<void> {
        const act = async (note: OpenNote, type: (work: () => void) => unknown) => {
            note.select(note.text().length);
            await type(() => note.type(typed));
            note.key(key);
            return note.text();
        };
        const wanted = await act(await OpenNote.with(ABOVE + text), (work) => work());
        expect(await act(await open(text), (work) => SlowClock.run(work))).toBe(wanted);
    }

    it("go on with a list on Enter", () => same("- Wate", "r", "Enter"));

    it("take the mark of an empty quote line on Backspace", () =>
        same("> Water\n>", " ", "Backspace"));

    const address = "https://example.invalid";

    function paste(note: OpenNote): void {
        const event = new Event("paste", { bubbles: true, cancelable: true });
        Object.defineProperty(event, "clipboardData", {
            value: {
                files: [],
                types: ["text/plain"],
                getData: (type: string) => (type === "text/plain" ? address : ""),
            },
        });
        note.editor.view.contentDOM.dispatchEvent(event);
    }

    it("put an address as it is over words in a block of code", async () => {
        const note = await open("```\nWater mint\n```");
        choose(note, "mint");
        paste(note);
        expect(note.text()).toBe(`${ABOVE}\`\`\`\nWater ${address}\n\`\`\``);
    });

    it("put no link into a link that they have not read", async () => {
        const note = await open("[Water min](Herbs.md)");
        const from = at(note, "min");
        // One step for the change and the choice, so that no later step brings the tree.
        await SlowClock.run(() =>
            note.editor.view.dispatch({
                changes: { from: from + 3, insert: "t" },
                selection: { anchor: from, head: from + 4 },
            }),
        );
        paste(note);
        expect(note.text()).toBe(`${ABOVE}[Water ${address}](Herbs.md)`);
    });

    it("take the finished tree with no edit, save or step of undo", async () => {
        const changed = vi.fn();
        const note = await open("- Water", { changed });
        const { view } = note.editor;
        const before = await note.api.openDocument("sample", OpenNote.PATH);
        const dispatch = vi.spyOn(view, "dispatch");
        ParsedState.publish(view);
        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(view.state.selection.main.head).toBe(0);
        expect(undoDepth(view.state)).toBe(0);
        expect(changed).not.toHaveBeenCalled();
        await note.editor.flush();
        expect((await note.api.openDocument("sample", OpenNote.PATH)).version).toBe(before.version);
        // Nothing is sent when the view has the tree.
        ParsedState.publish(view);
        expect(dispatch).toHaveBeenCalledTimes(1);
    });

    it("close no open cell with that empty step", async () => {
        const table = await Table.with();
        table.click(1, 0);
        table.note.editor.view.dispatch({});
        expect(table.at()).toEqual([1, 0]);
        expect(document.activeElement).toBe(table.field);
    });
});

// The parser gets no further within its time, so nothing may work on what it has.
describe("a note that takes too long to read", () => {
    // More blocks than all the tries of one press can read.
    const TEXT = `**Water** mint\n\n- Basil${"\n\nSage".repeat(100)}`;
    const late = <T>(work: () => T) => SlowClock.run(work, 2000);

    it("is not changed by a tool of the format", async () => {
        const note = await open(TEXT);
        choose(note, "Basil");
        const { view } = note.editor;
        await late(() => {
            expect(InlineFormat.toggle(view, "bold")).toBe(false);
            expect(LineStyle.set(view, "h1")).toBe(false);
            expect(LinkFormat.make(view)).toBe(false);
        });
        expect(note.text()).toBe(ABOVE + TEXT);
    });

    // A key is never swallowed: a sign of a mark that goes with it shows, and one undo brings it back.
    it.each([
        ["Backspace", " mint", "**Water* mint"],
        ["Delete", "** mint", "**Water* mint"],
    ])("does the plain work of %s", async (key, before, left) => {
        const note = await open(TEXT);
        // Moving the caret reads the note too, so it is as late as the key.
        await late(() => {
            note.select(at(note, before));
            note.key(key);
        });
        expect(note.text()).toBe(ABOVE + TEXT.replace("**Water** mint", left));
        undo(note.editor.view);
        expect(note.text()).toBe(ABOVE + TEXT);
    });

    it("waits for the parser once for one key", async () => {
        // So long that a second wait would not get to its end either.
        const note = await open(`${TEXT}${"\n\nSage".repeat(900)}`);
        await late(() => note.select(at(note, " mint")));
        let now = Date.now();
        const clock = vi.spyOn(Date, "now").mockImplementation(() => (now += 10));
        const before = now;
        note.key("Backspace");
        clock.mockRestore();
        // One wait is one second of this clock, and two would be more than that.
        expect(now - before).toBeLessThan(2000);
    });

    it("copies and cuts the chosen words as they are", async () => {
        const note = await open(TEXT);
        choose(note, "Water");
        expect(await late(() => clip(note, "copy"))).toBe("Water");
        expect(await late(() => clip(note, "cut"))).toBe("Water");
        expect(note.text()).toBe(ABOVE + TEXT.replace("Water", ""));
    });

    it("copies and cuts plain words from the menu", async () => {
        const note = await open(TEXT);
        choose(note, "Water");
        const writeText = vi.spyOn(navigator.clipboard, "writeText");
        const menu = new EditorMenu(note.api, "sample", OpenNote.PATH, null!, () => undefined);
        // Building the menu reads the note too.
        const entries = await late(() => menu.textEntries(note.editor.view));
        await late(() => {
            for (const entry of entries) {
                if (typeof entry === "object" && "pick" in entry && entry.label === "Cut") {
                    (entry.pick as () => void)();
                }
            }
        });
        expect(writeText).toHaveBeenCalledWith("Water");
        // The cut comes a moment later, when the parser can be further.
        await vi.waitFor(() => expect(note.text()).not.toContain("Water"));
    });

    // The table is read to the end before the guard asks, so it is never without a tree.
    it("still keeps typed words apart from a table", async () => {
        const table = await Table.with(`${NOTE}${"\n\nSage".repeat(100)}`);
        const end = table.text().indexOf(TABLE) + TABLE.length;
        await late(() => {
            table.note.select(end);
            table.note.type("Mint");
        });
        expect(table.text()).toContain(`${TABLE}\n\nMint`);
    });

    it("moves no dragged words", async () => {
        const note = await open(TEXT);
        choose(note, "Water");
        const { view } = note.editor;
        const from = at(note, "Water");
        const end = view.state.doc.length;
        await late(() =>
            view.dispatch({
                changes: [
                    { from, to: from + 5 },
                    { from: end, insert: "Water" },
                ],
                userEvent: "move.drop",
            }),
        );
        expect(note.text()).toBe(ABOVE + TEXT);
    });

    it("has no place for the link of a file", async () => {
        const note = await open(TEXT);
        const link = { path: "leaf.png", insert: "![[leaf.png]]", embeds: true };
        const spec = await late(() => EmbedPlace.changes(note.editor.view.state, "end", [link]));
        expect(spec).toBeNull();
    });

    it("draws the picture of an embed when the parser gets there", async () => {
        // Near the top, so that it is on the screen, with much text under it.
        const api = new FakeApi();
        api.changeOnDisk(FakeApi.REPO_ID, "leaf.png", "made-up picture");
        const note = await late(() => OpenNote.with(`${ABOVE}![[leaf.png]]\n\n${TEXT}`, {}, api));
        const picture = () => note.editor.view.contentDOM.querySelector(".cm-embed");
        expect(picture()).toBeNull();
        await vi.waitFor(() => expect(picture()).not.toBeNull(), { timeout: 3000 });
    });
});
