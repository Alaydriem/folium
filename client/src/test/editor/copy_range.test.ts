import { undo } from "@codemirror/commands";
import { describe, expect, it } from "vitest";
import type { Overlays } from "../../js/app/overlay/Overlays";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";

/** Copy, cut and "Move to a new note" of a selection with hidden marks. */
describe("a selection that leaves the note", () => {
    const TWO = "Rake\n\n## Beds\n\ngo to **a**\n\n## Hoses\nend";
    const letters = (text: string) => text.replace(/[^A-Za-z]/g, "");

    /** What the clipboard holds after a copy or a cut. */
    function clip(note: OpenNote, kind: "copy" | "cut"): string {
        let held = "";
        const event = new Event(kind, { bubbles: true, cancelable: true });
        const clipboardData = {
            setData: (_type: string, text: string) => void (held = text),
            clearData: () => {},
        };
        Object.defineProperty(event, "clipboardData", { value: clipboardData });
        note.editor.view.contentDOM.dispatchEvent(event);
        return held;
    }

    // The chosen part, what the clipboard holds, and what stays.
    const PARTS = [
        ["go to a\n## Beds", 0, 13, "go to a\n## Be", "ds"],
        ["go to a\n## Beds", 3, 15, "to a\n## Beds", "go "],
        ["a\n# **Beds** b", 0, 8, "a\n# **Be**", "**ds** b"],
        [TWO, 0, 34, TWO.slice(0, 34), "es\nend"],
        [TWO, 2, 40, TWO.slice(2, 40), "Ra"],
    ] as const;

    it.each(PARTS)("in %j from %i to %i is %j", async (text, from, to, copied, left) => {
        const note = await OpenNote.with(text);
        note.select(from, to);
        expect(clip(note, "copy")).toBe(copied);
        expect(note.text()).toBe(text);
        expect(clip(note, "cut")).toBe(copied);
        expect(letters(note.text())).toBe(letters(left));
        undo(note.editor.view);
        expect(note.text()).toBe(text);
    });

    it.each([
        TWO,
        "go to a\n## Beds",
        "- # Beds\n- b",
        "> a\n> # Beds",
        "a **b *c* d** e\n# **Fg** h",
        "* [ ] a `b`\n* _c d_",
    ])("holds each letter that a cut takes, in %j", async (text) => {
        const note = await OpenNote.with(text);
        for (let from = 0; from < text.length; from += 1) {
            for (let to = from + 1; to <= text.length; to += 1) {
                note.select(from, to);
                const held = clip(note, "cut");
                const what = `${from} to ${to} gives ${JSON.stringify(held)}`;
                expect(letters(held), what).toBe(letters(text.slice(from, to)));
                expect(letters(note.text()), what).toBe(
                    letters(text.slice(0, from) + text.slice(to)),
                );
                if (note.text() !== text) undo(note.editor.view);
                expect(note.text(), what).toBe(text);
            }
        }
    });

    it.each(PARTS)(
        "moves to a new note, in %j from %i to %i",
        async (text, from, to, copied, left) => {
            const overlays = {
                prompt: { ask: async () => "New" },
                toast: { show: () => {} },
            } as unknown as Overlays;
            const note = await OpenNote.with(text, { overlays });
            note.select(from, to);
            await note.editor.menu!.moveOut(note.editor.view);
            const made = await note.api.openDocument(FakeApi.REPO_ID, "New.md");
            expect(made.text).toBe(copied);
            expect(note.text()).toContain("[[New]]");
            expect(letters(note.text().replace("[[New]]", ""))).toBe(letters(left));
            undo(note.editor.view);
            expect(note.text()).toBe(text);
        },
    );
});
