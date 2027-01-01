import { describe, expect, it, vi } from "vitest";
import { EditorSelection } from "@codemirror/state";
import { HtmlToMarkdown } from "../../js/app/editor/HtmlToMarkdown";
import type { PickerState } from "../../js/app/editor/PickerState";
import { RemoteImages } from "../../js/app/editor/RemoteImages";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";

function shown(note: OpenNote): string {
    return note.editor.view.contentDOM.textContent ?? "";
}

describe("live formatting", () => {
    it("hides bold and heading marks with the cursor inside, and changes no text", async () => {
        const text = "## Head\n\nSome **bold** text.";
        const note = await OpenNote.with(text);
        note.focus();
        note.select(text.indexOf("bold") + 1);
        expect(shown(note)).toBe("HeadSome bold text.");
        expect(note.text()).toBe(text);
    });

    it("shows the marks of a link only where the cursor is", async () => {
        const note = await OpenNote.with("See [[Garden/Soil]] now.\nx");
        expect(shown(note)).toContain("See Soil now.");
        note.focus();
        note.select(8);
        await vi.waitFor(() => expect(shown(note)).toContain("[[Garden/Soil]]"));
    });

    it("shows a task as a box that writes its mark into the text", async () => {
        const note = await OpenNote.with("\n- [ ] glue the shelf");
        const box = note.editor.view.contentDOM.querySelector<HTMLInputElement>(".cm-task")!;
        box.click();
        expect(note.text()).toBe("\n- [x] glue the shelf");
    });

    it("keeps the box and the bullet when the caret enters the line, so no text moves", async () => {
        const text = "x\n\n- [ ] glue the shelf\n  - sand it\n1. wax it";
        const note = await OpenNote.with(text);
        const before = shown(note);
        note.focus();
        for (const at of ["- [ ]", "glue", "- sand", "1. wax"]) {
            note.select(text.indexOf(at));
            expect(shown(note)).toBe(before);
        }
        expect(before).not.toContain("[ ]");
        expect(note.text()).toBe(text);
    });

    it("hangs the wrapped lines of a list item under its first word", async () => {
        const note = await OpenNote.with("x\n- [ ] glue\n- sand\n  - wax\n1. oil\nplain");
        const lines = [...note.editor.view.contentDOM.querySelectorAll(".cm-line")];
        const kinds = lines.map((line) => /cm-list-(task|bullet|number)/.exec(line.className)?.[1]);
        expect(kinds).toEqual([undefined, "task", "bullet", "bullet", "number", undefined]);
        expect(lines[3].getAttribute("style")).toContain("--list-indent");
    });

    it("shows entities as their characters and stage directions muted", async () => {
        const note = await OpenNote.with("\n<waves at the camera> a &amp; b");
        expect(shown(note)).toContain("a & b");
        expect(note.editor.view.contentDOM.querySelector(".cm-stage")?.textContent).toBe(
            "<waves at the camera>",
        );
    });

    it("keeps the marks in a copy of selected bold text", async () => {
        const note = await OpenNote.with("a **bold** b");
        const copied = (from: number, to: number) => {
            note.select(from, to);
            let text = "";
            const event = new Event("copy", { bubbles: true, cancelable: true });
            Object.assign(event, {
                clipboardData: { setData: (_: string, value: string) => (text = value) },
            });
            note.editor.view.contentDOM.dispatchEvent(event);
            return text;
        };
        expect(copied(4, 8)).toBe("**bold**");
        expect(copied(5, 7)).toBe("**ol**");
    });

    it("erases for two cursors at once", async () => {
        const note = await OpenNote.with("**ab** **cd**");
        note.editor.view.dispatch({
            selection: EditorSelection.create([
                EditorSelection.cursor(4),
                EditorSelection.cursor(11),
            ]),
        });
        note.key("Backspace");
        expect(note.text()).toBe("**a** **c**");
    });
});

describe("the link picker", () => {
    async function typing(): Promise<{ note: OpenNote; state: () => PickerState | null }> {
        let state: PickerState | null = null;
        const note = await OpenNote.with("go ", { picker: (next) => (state = next) });
        note.select(3);
        note.type("[[soi");
        await vi.waitFor(() => expect(state?.query).toBe("soi"));
        return { note, state: () => state };
    }

    it("Enter writes the selected link", async () => {
        const { note, state } = await typing();
        note.key("Enter");
        expect(note.text()).toBe("go [[Soil]]");
        expect(state()).toBeNull();
    });

    it("Ctrl+Enter makes a note with the typed name and links to it", async () => {
        const { note } = await typing();
        note.key("Enter", { ctrlKey: true });
        await vi.waitFor(() => expect(note.text()).toBe("go [[soi]]"));
        await vi.waitFor(async () =>
            expect((await note.api.openDocument(FakeApi.REPO_ID, "soi.md")).text).toBe(""),
        );
    });
});

describe("paste and images", () => {
    it("turns rich text into Markdown, and leaves text with no format alone", () => {
        expect(
            HtmlToMarkdown.convert(
                '<h2>Jars</h2><p>Two <b>big </b>ones, see <a href="https://a.example/x">here</a>.</p>' +
                    "<ul><li>lid</li><li><em>ring</em></li></ul>",
            ),
        ).toBe("## Jars\n\nTwo **big** ones, see [here](https://a.example/x).\n\n- lid\n- *ring*");
        expect(HtmlToMarkdown.convert("<div><span>const a = 1;</span></div>")).toBeNull();
    });

    it("saves a pasted file in the repo and writes its link", async () => {
        const note = await OpenNote.with("a ");
        note.select(2);
        const event = new Event("paste", { bubbles: true, cancelable: true });
        Object.assign(event, {
            clipboardData: { files: [new File(["x"], "jar.png")], getData: () => "" },
        });
        note.editor.view.contentDOM.dispatchEvent(event);
        await vi.waitFor(() =>
            expect(note.text()).toBe("a \n![jar](.attachments/Sample.md/jar.png)"),
        );
    });

    it("loads at most 4 web images at a time", async () => {
        const api = new FakeApi();
        const waiting: (() => void)[] = [];
        api.loadRemoteImage = () =>
            new Promise((resolve) => waiting.push(() => resolve("data:image/png;base64,")));
        const images = new RemoteImages(api);
        const all = Array.from({ length: 6 }, (_, at) =>
            images.load(FakeApi.REPO_ID, `https://a.example/${at}`),
        );
        await Promise.resolve();
        expect(waiting).toHaveLength(4);
        waiting.shift()!();
        await vi.waitFor(() => expect(waiting).toHaveLength(4));
        while (waiting.length) {
            waiting.shift()!();
            await new Promise((resolve) => setTimeout(resolve));
        }
        await Promise.all(all);
    });
});

describe("links", () => {
    it("a click opens the note, Ctrl+click in a new tab", async () => {
        const opened: [string, boolean][] = [];
        const note = await OpenNote.with("See [[Garden/Soil]].", {
            host: {
                openNote: (path, options) => opened.push([path, options.newTab]),
                openFile: () => {},
                openWeb: () => {},
            },
        });
        const press = (ctrlKey: boolean) =>
            note.editor.view.contentDOM
                .querySelector(".cm-link")!
                .dispatchEvent(
                    new MouseEvent("mousedown", { bubbles: true, cancelable: true, ctrlKey }),
                );
        press(false);
        press(true);
        await vi.waitFor(() =>
            expect(opened).toEqual([
                ["Garden/Soil.md", false],
                ["Garden/Soil.md", true],
            ]),
        );
    });
});
