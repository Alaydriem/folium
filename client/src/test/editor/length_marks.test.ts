import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import LengthMarks from "../../components/editor/LengthMarks.svelte";
import { NoteOutline } from "../../js/app/editor/NoteOutline";
import { OpenNote } from "./open";

const outline = new NoteOutline("# Sowing\nSeeds.\n# Harvest\nBaskets.", "Water plan");

// The page of the test has no layout, so the part that scrolls is given its sizes.
function page(inset: number, width = 900) {
    const scroller = document.body.appendChild(document.createElement("div"));
    const columns = scroller.appendChild(document.createElement("div"));
    columns.style.paddingRight = `${inset}px`;
    const size = { width, height: 100 };
    Object.defineProperties(scroller, {
        clientWidth: { get: () => size.width },
        offsetWidth: { get: () => size.width },
        clientHeight: { get: () => size.height },
        scrollHeight: { value: 500 },
    });
    return { scroller, size };
}

const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
const rest = () => new Promise((done) => setTimeout(done, 200));
const marks = () => screen.queryByRole("button", { name: "Headings of this note" });

function show(scroller: HTMLElement, lines = vi.fn(() => [1, 2] as [number, number])) {
    render(LengthMarks, { outline, scroller, lines, onheading: () => {} });
    return lines;
}

afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
});

describe("the place of the length marks", () => {
    // The dashes are 26 px wide, and what is beside the note ends where the inset starts.
    it.each([
        [96, 10],
        [48, 10],
        [40, 2],
    ])("keeps 12 px from what an inset of %i px ends", async (inset, from) => {
        show(page(inset).scroller);
        await waitFor(() => expect(marks()).not.toBeNull());

        const edge = document.querySelector<HTMLElement>(".length-edge")!;
        expect(edge.style.getPropertyValue("--from")).toBe(`${from}px`);
        expect(inset - from - 26).toBeGreaterThanOrEqual(12);
    });

    it("shows no marks in an inset without that room", async () => {
        show(page(39).scroller);
        await frame();

        expect(marks()).toBeNull();
    });

    it("measures nothing for marks that the layout hides", async () => {
        const { scroller } = page(96);
        const lines = show(scroller);
        await waitFor(() => expect(lines).toHaveBeenCalled());
        document.querySelector<HTMLElement>(".length-edge")!.style.display = "none";
        lines.mockClear();

        await fireEvent.scroll(scroller);
        await frame();

        expect(lines).not.toHaveBeenCalled();
    });
});

describe("the list of the length marks", () => {
    it("does not open later when the room went while the pointer rested", async () => {
        const { scroller, size } = page(96);
        show(scroller);
        await waitFor(() => expect(marks()).not.toBeNull());
        await fireEvent.pointerEnter(document.querySelector(".length-marks")!);

        size.width = 500;
        await fireEvent.scroll(scroller);
        await waitFor(() => expect(marks()).toBeNull());
        await rest();
        size.width = 900;
        await fireEvent.scroll(scroller);
        await waitFor(() => expect(marks()).not.toBeNull());

        expect(screen.queryByRole("menu")).toBeNull();
    });

    it("closes on Escape when the pointer opened it, and does nothing else", async () => {
        show(page(96).scroller);
        await waitFor(() => expect(marks()).not.toBeNull());
        const text = document.body.appendChild(document.createElement("textarea"));
        const other = vi.fn();
        text.addEventListener("keydown", other);
        text.focus();
        await fireEvent.pointerEnter(document.querySelector(".length-marks")!);
        await screen.findByRole("menu", { name: "Headings" });

        const unused = await fireEvent.keyDown(text, { key: "Escape" });

        expect(unused).toBe(false);
        expect(other).not.toHaveBeenCalled();
        await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
        expect(document.activeElement).toBe(text);
        // With the list closed, the key is the text's again.
        await fireEvent.keyDown(text, { key: "Escape" });
        expect(other).toHaveBeenCalledOnce();
    });

    it("leaves Escape to the other side while its note is not in use", async () => {
        const lines = () => [1, 2] as [number, number];
        const props = { outline, scroller: page(96).scroller, lines, onheading: () => {} };
        render(LengthMarks, { ...props, active: false });
        await waitFor(() => expect(marks()).not.toBeNull());
        await fireEvent.pointerEnter(document.querySelector(".length-marks")!);
        await screen.findByRole("menu", { name: "Headings" });

        const unused = await fireEvent.keyDown(document.body, { key: "Escape" });

        expect(unused).toBe(true);
        expect(screen.getByRole("menu", { name: "Headings" })).toBeInTheDocument();
    });
});

describe("the present heading of the length marks", () => {
    it("is the last one in sight when the note is at its end", async () => {
        const { scroller } = page(96);
        show(
            scroller,
            vi.fn(() => [2, 4] as [number, number]),
        );
        await waitFor(() => expect(marks()).not.toBeNull());
        const present = () => document.querySelector('[aria-current="location"]')?.textContent;
        await fireEvent.pointerEnter(document.querySelector(".length-marks")!);
        await screen.findByRole("menu", { name: "Headings" });
        await waitFor(() => expect(present()?.trim()).toBe("Sowing"));

        scroller.scrollTop = 400;
        await fireEvent.scroll(scroller);

        await waitFor(() => expect(present()?.trim()).toBe("Harvest"));
    });
});

describe("the line at the top of a note", () => {
    it("is none while the first line stands under the top edge", async () => {
        const note = await OpenNote.with("# Sowing\nSeeds.");
        vi.spyOn(EditorView.prototype, "documentTop", "get").mockReturnValue(100);

        expect(note.editor.linesAt(8, 600)[0]).toBe(0);
        expect(note.editor.linesAt(100, 600)[0]).toBe(1);
        await note.editor.destroy();
    });
});
