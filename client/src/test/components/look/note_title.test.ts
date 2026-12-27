import { fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NoteTitle from "../../../components/look/panels/NoteTitle.svelte";

describe("the title of a note", () => {
    const onrename = vi.fn<(name: string, entered: boolean) => Promise<boolean>>();
    const ondone = vi.fn();
    const field = () => screen.getByRole("heading", { level: 1 });
    // The tasks that wait for the answer of a rename.
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    const show = (title = "Clay") => {
        const shown = render(NoteTitle, { props: { title, onrename, ondone } });
        field().focus();
        return shown;
    };
    const type = async (text: string) => {
        field().textContent = text;
        await fireEvent.input(field());
    };
    const press = async (key: string, more: KeyboardEventInit = {}) => {
        await fireEvent.keyDown(field(), { key, ...more });
        await settle();
    };

    beforeEach(() => {
        onrename.mockReset().mockResolvedValue(true);
        ondone.mockReset();
        vi.spyOn(document, "hasFocus").mockReturnValue(true);
    });

    afterEach(() => vi.restoreAllMocks());

    it("renames with Enter, and then goes on in the text", async () => {
        show();
        await type("  Stone ");
        await press("Enter");
        expect(onrename).toHaveBeenCalledExactlyOnceWith("Stone", true);
        expect(ondone).toHaveBeenCalledOnce();
    });

    it("renames when the person leaves it, and takes no focus", async () => {
        show();
        await type("Stone");
        await fireEvent.blur(field());
        await settle();
        expect(onrename).toHaveBeenCalledExactlyOnceWith("Stone", false);
        expect(ondone).not.toHaveBeenCalled();
    });

    it("goes back with Escape, which closes nothing else", async () => {
        const outside = vi.fn();
        window.addEventListener("keydown", outside);
        show();
        await type("Stone");
        await press("Escape");
        await fireEvent.blur(field());
        window.removeEventListener("keydown", outside);
        expect(field()).toHaveTextContent("Clay");
        expect(outside).not.toHaveBeenCalled();
        expect(onrename).not.toHaveBeenCalled();
    });

    it("keeps the name when the text is empty or the same", async () => {
        show();
        for (const text of ["", "  ", "Clay "]) {
            await type(text);
            await fireEvent.blur(field());
            expect(field().textContent).toBe("Clay");
        }
        await press("Enter");
        expect(onrename).not.toHaveBeenCalled();
        expect(ondone).toHaveBeenCalledOnce();
    });

    it("makes one line of pasted lines", async () => {
        const insert = vi.fn();
        Object.defineProperty(document, "execCommand", { value: insert, configurable: true });
        show();
        await fireEvent.paste(field(), {
            clipboardData: { getData: () => "Rose\r\n  beds\n" },
        });
        expect(insert).toHaveBeenCalledExactlyOnceWith("insertText", false, "Rose beds");
        Reflect.deleteProperty(document, "execCommand");
    });

    it("leaves the Enter of an input method alone", async () => {
        show();
        await type("Stone");
        await press("Enter", { isComposing: true });
        expect(onrename).not.toHaveBeenCalled();
    });

    it("takes the Enter of a phone keyboard", async () => {
        show();
        await type("Stone");
        const event = new InputEvent("beforeinput", {
            inputType: "insertParagraph",
            bubbles: true,
            cancelable: true,
        });
        field().dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(onrename).toHaveBeenCalledExactlyOnceWith("Stone", true);
    });

    it("starts one rename at a time", async () => {
        let end!: (done: boolean) => void;
        onrename.mockReturnValue(new Promise((resolve) => (end = resolve)));
        show();
        await type("Stone");
        await press("Enter");
        await press("Enter");
        await fireEvent.blur(field());
        end(true);
        await settle();
        expect(onrename).toHaveBeenCalledOnce();
    });

    it("keeps a refused name and the focus after Enter", async () => {
        onrename.mockResolvedValue(false);
        show();
        await type("a/b");
        await press("Enter");
        expect(field().textContent).toBe("a/b");
        expect(field()).toHaveFocus();
        expect(ondone).not.toHaveBeenCalled();
    });

    it("lets the person go after a refused name", async () => {
        onrename.mockResolvedValue(false);
        const other = document.body.appendChild(document.createElement("button"));
        show();
        await type("a/b");
        other.focus();
        await settle();
        expect(field().textContent).toBe("Clay");
        expect(other).toHaveFocus();
        other.remove();
    });

    it("keeps the typed text when the note gets another name meanwhile", async () => {
        const { rerender } = show();
        await type("Ston");
        await rerender({ title: "Loam" });
        expect(field().textContent).toBe("Ston");
        await press("Escape");
        expect(field().textContent).toBe("Loam");
    });

    it("waits while another window has the focus", async () => {
        show();
        await type("Ston");
        vi.mocked(document.hasFocus).mockReturnValue(false);
        await fireEvent.blur(field());
        await settle();
        expect(onrename).not.toHaveBeenCalled();
        expect(field().textContent).toBe("Ston");
    });

    it("renames when it goes away with a new name", async () => {
        const { unmount } = show();
        await type("Stone");
        unmount();
        await tick();
        expect(onrename).toHaveBeenCalledExactlyOnceWith("Stone", false);
    });

    it("takes no words of the note that are dragged to it, and leaves files to the page", () => {
        show();
        const over = (types: string[]) => {
            const event = new Event("dragover", { bubbles: true, cancelable: true });
            const dataTransfer = { types, files: [], dropEffect: "move" };
            Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
            field().dispatchEvent(event);
            return { refused: event.defaultPrevented, effect: dataTransfer.dropEffect };
        };
        expect(over(["text/plain"])).toEqual({ refused: true, effect: "none" });
        expect(over(["Files"])).toEqual({ refused: false, effect: "move" });
    });

    it("is only text without a way to rename", () => {
        render(NoteTitle, { props: { title: "Clay" } });
        expect(field()).toHaveTextContent("Clay");
        expect(field()).not.toHaveAttribute("contenteditable");
    });
});
