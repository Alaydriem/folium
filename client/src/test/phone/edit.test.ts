import { history } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhoneEdit } from "../../components/phone/PhoneEdit";

describe("phone edit bar", () => {
    let view: EditorView;

    const open = (doc: string, anchor = 0, head = anchor) => {
        view = new EditorView({
            parent: document.body,
            state: EditorState.create({
                doc,
                selection: { anchor, head },
                extensions: [history(), markdown({ base: markdownLanguage })],
            }),
        });
        return view;
    };
    const text = () => view.state.doc.toString();

    afterEach(() => {
        vi.restoreAllMocks();
        view.destroy();
    });

    it("makes the chosen lines a list and takes the marks away again", () => {
        open("Mint\nBasil", 0, 10);

        PhoneEdit.list(view);
        expect(text()).toBe("- Mint\n- Basil");
        PhoneEdit.list(view);
        expect(text()).toBe("Mint\nBasil");
    });

    it("gives a list line a check box in its place, and makes it normal text again", () => {
        open("  - Water the mint", 6);

        PhoneEdit.check(view);
        expect(text()).toBe("  - [ ] Water the mint");
        PhoneEdit.check(view);
        expect(text()).toBe("Water the mint");
    });

    // Each look at the clock costs 30 ms, so the editor has not read the last line yet.
    it("knows a check box on a slow phone", () => {
        let clock = Date.now();
        vi.spyOn(Date, "now").mockImplementation(() => (clock += 30));
        const above = "Mint\n\n".repeat(5);
        const line = "- [ ] Water";
        open(above + line, above.length + line.length);
        expect(syntaxTree(view.state).length).toBeLessThan(above.length);

        PhoneEdit.check(view);

        expect(text()).toBe(`${above}Water`);
    });

    it("turns a check box line into a plain list line", () => {
        open("- [x] Water", 8);

        PhoneEdit.list(view);

        expect(text()).toBe("- Water");
    });

    it("starts a link with the cursor inside it", () => {
        open("See ", 4);

        PhoneEdit.link(view);

        expect(text()).toBe("See [[]]");
        expect(view.state.selection.main.head).toBe(6);
    });

    it("makes the chosen words bold and undoes it", () => {
        open("Water the mint", 10, 14);

        PhoneEdit.bold(view);
        expect(text()).toBe("Water the **mint**");
        PhoneEdit.undo(view);
        expect(text()).toBe("Water the mint");
    });

    it("finds the editor from an element inside it", () => {
        open("Mint");

        expect(PhoneEdit.view(view.contentDOM)).toBe(view);
        expect(PhoneEdit.view(document.body)).toBeNull();
    });
});
