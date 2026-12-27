import { describe, expect, it, vi } from "vitest";
import { PhoneKeyboard } from "../../components/phone/PhoneKeyboard";
import { PhoneLinks } from "../../components/phone/PhoneLinks";
import { PhoneMenus } from "../../components/phone/PhoneMenus";
import { PhoneWords } from "../../components/phone/PhoneWords";
import { SentenceText } from "../../js/app/graph/SentenceText";
import { MENU_DIVIDER } from "../../js/app/overlay/Menu";

describe("phone logic", () => {
    it("counts words and not list marks", () => {
        expect(PhoneWords.label("# Beds\n\n- [ ] Water the mint -- now")).toBe("5 words");
    });

    it("takes the part that the keyboard covers", () => {
        expect(PhoneKeyboard.inset(844, 508, 0)).toBe(336);
        expect(PhoneKeyboard.inset(844, 844, 0)).toBe(0);
    });

    it("leaves tabs and keys out of a phone menu", () => {
        const entries = PhoneMenus.trim([
            { label: "Open in a new tab", icon: "tab" },
            { label: "Rename", icon: "pencil", hint: "F2" },
            MENU_DIVIDER,
        ]);

        expect(entries).toEqual([
            { label: "Rename", icon: "pencil", hint: undefined },
            MENU_DIVIDER,
        ]);
    });

    it("shows a sentence without its list, check box, quote and heading signs", () => {
        expect(SentenceText.clean("- [x] Repair the fence.")).toBe("Repair the fence.");
        expect(SentenceText.clean("  2. Sow beans.")).toBe("Sow beans.");
        expect(SentenceText.clean("> ## Autumn work")).toBe("Autumn work");
        expect(SentenceText.clean("Sow - then water.")).toBe("Sow - then water.");
    });
});

describe("phone graph card", () => {
    it("counts the notes near one note and the folders that they are in", () => {
        const lines = [
            { a: "Plants/Basil.md", b: "Welcome.md" },
            { a: "Welcome.md", b: "Plants/Mint.md" },
            { a: "Welcome.md", b: "Beds/North bed.md" },
            { a: "Plants/Mint.md", b: "Plants/Basil.md" },
        ];

        expect(PhoneLinks.label("Welcome.md", lines)).toBe("3 linked notes in 2 folders");
        expect(PhoneLinks.label("Beds/North bed.md", lines)).toBe("1 linked note in 1 folder");
    });
});

describe("phone keyboard", () => {
    // A window that the keyboard can make smaller, as a whole or only in the part that shows.
    const screen = () => {
        const view = Object.assign(new EventTarget(), { height: 903, offsetTop: 0 });
        vi.stubGlobal("visualViewport", view);
        vi.stubGlobal("innerHeight", 903);
        const reveal = vi.fn();
        const stop = PhoneKeyboard.watch(() => {}, reveal);
        const shrink = (window: number, visible: number) => {
            vi.stubGlobal("innerHeight", window);
            view.height = visible;
            view.dispatchEvent(new Event("resize"));
        };
        const end = () => {
            stop();
            vi.unstubAllGlobals();
            document.body.replaceChildren();
        };
        return { reveal, shrink, end };
    };

    const type = () => {
        const field = document.body.appendChild(document.createElement("textarea"));
        field.focus();
    };

    it("shows the cursor again when the window gets smaller under a text field", () => {
        const { reveal, shrink, end } = screen();
        type();

        shrink(583, 583);

        expect(reveal).toHaveBeenCalledTimes(1);
        end();
    });

    it("shows the cursor again when the keyboard covers part of the window", () => {
        const { reveal, shrink, end } = screen();

        shrink(903, 583);

        expect(reveal).toHaveBeenCalledTimes(1);
        end();
    });

    it("moves nothing when the window gets smaller and no text field has the focus", () => {
        const { reveal, shrink, end } = screen();

        shrink(583, 583);

        expect(reveal).not.toHaveBeenCalled();
        end();
    });
});
