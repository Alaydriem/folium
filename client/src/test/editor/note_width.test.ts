import { fireEvent, render, screen } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { tick } from "svelte";
import { get } from "svelte/store";
import { beforeEach, describe, expect, it } from "vitest";
import NotePage from "../../components/look/frames/NotePage.svelte";
import { NoteWidth } from "../../components/look/frames/NoteWidth";
import NoteWidthSetting from "../../components/repos/NoteWidthSetting.svelte";
import { AppStore } from "../../js/app/services/AppStore";

async function saved(): Promise<unknown> {
    return (await AppStore.load()).get("note_width");
}

async function put(value: unknown): Promise<void> {
    await (await AppStore.load()).set("note_width", value);
}

function note(container: HTMLElement): HTMLElement {
    return container.querySelector<HTMLElement>(".columns > .note")!;
}

beforeEach(async () => {
    await NoteWidth.keep({ choice: "fill", px: 900 });
});

describe("the width of a note", () => {
    it("sets no limit for Fill the window", () => {
        const { container } = render(NotePage);

        expect(note(container).style.maxWidth).toBe("");
        expect(note(container).style.marginInline).toBe("");
    });

    it("uses the number and centers the note for Fixed, in every open note at once", async () => {
        const first = render(NotePage);
        const second = render(NotePage);

        NoteWidth.show({ choice: "fixed", px: 1100 });
        await tick();

        for (const { container } of [first, second]) {
            expect(note(container).style.maxWidth).toBe("1100px");
            expect(note(container).style.marginInline).toBe("auto");
        }
    });

    it("stays after a restart", async () => {
        await NoteWidth.keep({ choice: "fixed", px: 1200 });
        // What is in memory is lost with the window.
        NoteWidth.show({ choice: "fill", px: 900 });

        await expect(NoteWidth.kept()).resolves.toEqual({ choice: "fixed", px: 1200 });
        expect(get(NoteWidth.value)).toEqual({ choice: "fixed", px: 1200 });
    });

    it.each([
        [undefined, "fill", 900],
        ["wide", "fill", 900],
        [{ choice: "huge", px: 1000 }, "fill", 1000],
        [{ choice: "fixed", px: "1000" }, "fixed", 900],
        [{ choice: "fixed", px: Number.NaN }, "fixed", 900],
        [{ choice: "fixed", px: 20 }, "fixed", 560],
        [{ choice: "fixed", px: 9000 }, "fixed", 1600],
    ])("reads the saved value %o", async (value, choice, px) => {
        await put(value);

        await expect(NoteWidth.kept()).resolves.toEqual({ choice, px });
    });

    it("keeps what was chosen while the store was still read", async () => {
        await put({ choice: "fill", px: 900 });
        const reading = NoteWidth.kept();
        NoteWidth.show({ choice: "fixed", px: 700 });
        await reading;

        expect(get(NoteWidth.value)).toEqual({ choice: "fixed", px: 700 });
    });
});

describe("the setting of the note width", () => {
    const slider = () => screen.getByRole("slider", { name: "Width of a note" });

    it("has a slider that is off, but shows its number, for Fill the window", () => {
        render(NoteWidthSetting);

        screen.getByText("For all notes on this computer.");
        screen.getByRole("radiogroup", { name: "Note width" });
        expect(screen.getByRole("radio", { name: "Fill the window" })).toBeChecked();
        expect(slider()).toBeDisabled();
        expect(slider()).toHaveAttribute("min", "560");
        expect(slider()).toHaveAttribute("max", "1600");
        expect(slider()).toHaveAttribute("step", "20");
        screen.getByText("900 px");
    });

    it("saves the choice, and the number only when the slider stops", async () => {
        render(NoteWidthSetting);

        await userEvent.click(screen.getByRole("radio", { name: "Fixed" }));
        expect(slider()).toBeEnabled();
        await expect(saved()).resolves.toEqual({ choice: "fixed", px: 900 });

        await fireEvent.input(slider(), { target: { value: "1040" } });
        expect(get(NoteWidth.value)).toEqual({ choice: "fixed", px: 1040 });
        screen.getByText("1040 px");
        await expect(saved()).resolves.toEqual({ choice: "fixed", px: 900 });

        await fireEvent.change(slider());
        await expect(saved()).resolves.toEqual({ choice: "fixed", px: 1040 });

        await userEvent.click(screen.getByRole("radio", { name: "Fill the window" }));
        await expect(saved()).resolves.toEqual({ choice: "fill", px: 1040 });
    });
});
