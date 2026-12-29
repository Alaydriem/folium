import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import LengthMarks from "../../components/editor/LengthMarks.svelte";
import { NoteDetails } from "../../js/app/editor/NoteDetails";
import { NoteOutline } from "../../js/app/editor/NoteOutline";
import { OpenNote } from "./open";

const beds = [
    "# Beds",
    "",
    "## North",
    "Beans.",
    "### Water",
    "Twice.",
    "## South",
    "### Water",
    "Once.",
].join("\n");

// A note with `count` lines, where `at` says which line is a heading of which level.
function long(count: number, at: (line: number) => number = () => 0): string {
    return Array.from({ length: count }, (_, index) => {
        const level = at(index + 1);
        return level ? `${"#".repeat(level)} Bed ${index + 1}` : "Water the beans.";
    }).join("\n");
}

describe("the outline of a note", () => {
    it("gives each heading its level and line, also two with one name", () => {
        const { headings } = new NoteOutline(beds, "Beds");

        expect(headings.map(({ label, level, line }) => [label, level, line])).toEqual([
            ["North", 2, 3],
            ["Water", 3, 5],
            ["South", 2, 7],
            ["Water", 3, 8],
        ]);
    });

    it("says the last heading at or above the top line, and none above the first", () => {
        const outline = new NoteOutline(beds, "Beds");

        expect([1, 2, 3, 4, 5, 7, 8, 9].map((line) => outline.present(line))).toEqual([
            -1, -1, 0, 0, 1, 2, 3, 3,
        ]);
    });

    it("gives the part that is read", () => {
        expect(NoteOutline.part(0, 500, 2000)).toBe(0);
        expect(NoteOutline.part(750, 500, 2000)).toBe(0.5);
        expect(NoteOutline.part(1600, 500, 2000)).toBe(1);
        expect(NoteOutline.part(0, 500, 400)).toBe(1);
        expect(NoteOutline.fits(500, 500)).toBe(true);
        expect(NoteOutline.fits(500, 900)).toBe(false);
    });

    it("has at most 40 marks, where headings of level 1 and 2 stay first", () => {
        // 30 headings of level 3 come before 30 of level 2.
        const text = long(600, (line) => (line % 10 ? 0 : line <= 300 ? 3 : 2));
        const { marks } = new NoteOutline(text, "Beds");

        expect(marks).toHaveLength(40);
        expect(marks.filter((mark) => mark.level === 2)).toHaveLength(30);
        expect(marks.filter((mark) => mark.level === 3)).toHaveLength(10);
        const lines = marks.map((mark) => mark.line);
        expect(lines).toEqual([...lines].sort((a, b) => a - b));
    });

    it("gives headings that are close together a mark each, in their order", () => {
        const text = long(400, (line) => (line > 395 ? 2 : line <= 3 ? 1 : 0));
        const { marks } = new NoteOutline(text, "Beds");

        expect(marks.filter((mark) => mark.level > 0).map((mark) => mark.line)).toEqual([
            1, 2, 3, 396, 397, 398, 399, 400,
        ]);
        expect(marks).toHaveLength(40);
    });

    it("marks the part on the screen", () => {
        const outline = new NoteOutline(long(400), "Beds");
        const shown = outline.shown(101, 150);

        expect(shown.indexOf(true)).toBe(10);
        expect(shown.lastIndexOf(true)).toBe(14);
    });

    it("reads a note of 5,000 lines one time, however often it is asked", () => {
        const read = vi.spyOn(NoteDetails, "headings");
        const outline = new NoteOutline(
            long(5000, (line) => (line % 100 ? 0 : 2)),
            "Beds",
        );

        for (let line = 1; line <= 5000; line += 25) {
            outline.present(line);
            outline.shown(line, line + 40);
        }

        expect(read).toHaveBeenCalledTimes(1);
        read.mockRestore();
    });
});

describe("going to a line", () => {
    it("reaches the second of two equal names", async () => {
        const note = await OpenNote.with(beds);

        note.editor.goToLine(8);

        const { state } = note.editor.view;
        expect(state.doc.lineAt(state.selection.main.head).number).toBe(8);
        await note.editor.destroy();
    });
});

describe("the length marks", () => {
    afterEach(() => vi.useRealTimers());

    function page(change: { height?: number; inset?: number; width?: number } = {}) {
        const { height = 4000, inset = 96, width = 900 } = change;
        const scroller = document.body.appendChild(document.createElement("div"));
        const columns = scroller.appendChild(document.createElement("div"));
        columns.style.paddingRight = `${inset}px`;
        const sizes = { clientHeight: 600, scrollHeight: height, clientWidth: width };
        for (const [name, value] of Object.entries(sizes)) {
            Object.defineProperty(scroller, name, { value, configurable: true });
        }
        return scroller;
    }

    async function show(text = beds, scroller = page(), top = 1) {
        const at = { top };
        const lines = vi.fn((): [number, number] => [at.top, at.top + 2]);
        const onheading = vi.fn();
        const outline = new NoteOutline(text, "Beds");
        const view = render(LengthMarks, { outline, scroller, lines, onheading });
        await frame();
        return { ...view, at, lines, onheading, scroller };
    }

    const frame = () => new Promise((done) => setTimeout(done, 40));
    const marks = () => screen.queryByRole("button", { name: "Headings of this note" });
    const list = () => screen.queryByRole("menu", { name: "Headings" });
    const entries = () => screen.getAllByRole("menuitem");
    const dashes = (container: HTMLElement) => container.querySelectorAll(".dash");

    it("are not shown for a note on one screen", async () => {
        const { container } = await show(beds, page({ height: 600 }));

        expect(dashes(container)).toHaveLength(0);
        expect(marks()).toBeNull();
    });

    it.each([{ inset: 18 }, { width: 500 }])("are not shown without room: %o", async (room) => {
        const { container } = await show(beds, page(room));

        expect(dashes(container)).toHaveLength(0);
    });

    it("open no list for a note with no heading", async () => {
        const { container } = await show(long(100));

        expect(dashes(container).length).toBeGreaterThan(0);
        expect(marks()).toBeNull();
        await fireEvent.pointerEnter(container.querySelector(".marks")!.parentElement!);
        await new Promise((done) => setTimeout(done, 200));
        expect(list()).toBeNull();
    });

    it("open the list after the pointer rests, with steps by level", async () => {
        const { container } = await show();
        vi.useFakeTimers();
        const area = container.querySelector(".length-marks")!;

        await fireEvent.pointerEnter(area);
        await vi.advanceTimersByTimeAsync(100);
        expect(list()).toBeNull();
        await vi.advanceTimersByTimeAsync(40);

        expect(entries().map((entry) => entry.textContent?.trim())).toEqual([
            "North",
            "Water",
            "South",
            "Water",
        ]);
        expect(entries().map((entry) => entry.dataset.step)).toEqual(["0", "1", "0", "1"]);

        await fireEvent.pointerLeave(area);
        await vi.advanceTimersByTimeAsync(200);
        expect(list()).toBeNull();
    });

    it("go to the second of two equal names by its line", async () => {
        const { onheading } = await show();
        await fireEvent.focus(marks()!);

        await fireEvent.click(entries()[3]);

        expect(onheading).toHaveBeenCalledWith(expect.objectContaining({ line: 8 }));
    });

    it("work with the keyboard", async () => {
        await show(beds, page(), 5);
        marks()!.focus();
        await vi.waitFor(() => expect(list()).not.toBeNull());

        // The first step down goes to the present heading.
        await fireEvent.keyDown(marks()!, { key: "ArrowDown" });
        expect(document.activeElement).toBe(entries()[1]);
        await fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
        expect(document.activeElement).toBe(entries()[2]);
        await fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
        expect(document.activeElement).toBe(entries()[1]);

        await fireEvent.keyDown(document.activeElement!, { key: "Escape" });
        expect(list()).toBeNull();
        expect(document.activeElement).toBe(marks());
        await fireEvent.keyDown(marks()!, { key: "Enter" });
        await fireEvent.click(marks()!);
        expect(list()).not.toBeNull();
    });

    it("follow the scroll, at most once for each frame", async () => {
        const { at, lines, scroller, container } = await show(long(400, () => 0));
        const first = () => [...dashes(container)].findIndex((dash) => dash.matches(".here"));
        expect(first()).toBe(0);
        lines.mockClear();

        at.top = 101;
        for (let step = 0; step < 5; step++) await fireEvent.scroll(scroller);
        await frame();

        expect(lines).toHaveBeenCalledTimes(1);
        expect(first()).toBe(10);
    });
});

describe("a heading of a text that changed", () => {
    const before = "## Water\nA.\n## Water\nB.";
    const [, second] = new NoteOutline(before, "Plan").headings;

    it("is found by its name, and by which of that name it is", () => {
        const now = new NoteOutline(`New.\n\n${before}`, "Plan");
        expect(
            NoteOutline.lineNow(second, new NoteOutline(before, "Plan").headings, now.headings),
        ).toBe(5);
    });

    it("keeps its old line when no heading has its name", () => {
        const headings = new NoteOutline(before, "Plan").headings;
        expect(NoteOutline.lineNow(second, headings, [])).toBe(3);
    });
});
