import { toggleComment } from "@codemirror/commands";
import { language } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CodeEditor } from "../../js/app/code/CodeEditor";
import { CodeColorProbe } from "../code_colors";
import { FakeApi } from "../fake_api";

// The page of the test tells of a moved selection inside the change that moved it, which the editor
// does not allow. A browser tells of it later, so the test says nothing.
const tell = document.dispatchEvent.bind(document);
document.dispatchEvent = (event: Event) => event.type === "selectionchange" || tell(event);

type Options = ConstructorParameters<typeof CodeEditor>[0];

const opened: CodeEditor[] = [];

async function open(
    text: string,
    path = "water.py",
    options: Partial<Options> = {},
    readOnly: string | null = null,
) {
    const api = new FakeApi();
    api.changeOnDisk(FakeApi.REPO_ID, path, text);
    const parent = document.body.appendChild(document.createElement("div"));
    const editor = new CodeEditor({ api, repoId: FakeApi.REPO_ID, parent, ...options });
    editor.open({ ...(await api.openDocument(FakeApi.REPO_ID, path)), read_only: readOnly });
    opened.push(editor);
    const view = editor.view;
    const onDisk = async (name = path) => (await api.openDocument(FakeApi.REPO_ID, name)).text;
    return { api, editor, view, parent, onDisk, text: () => view.state.doc.toString() };
}

function key(view: EditorView, name: string, modifiers: Partial<KeyboardEventInit> = {}) {
    view.contentDOM.dispatchEvent(
        new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...modifiers }),
    );
}

// What the browser hands the editor for a typed letter: the handlers first, then the plain edit.
function type(view: EditorView, insert: string) {
    const { from, to } = view.state.selection.main;
    const plain = () =>
        view.state.update({
            changes: { from, to, insert },
            selection: { anchor: from + insert.length },
            userEvent: "input.type",
        });
    const handled = view.state
        .facet(EditorView.inputHandler)
        .some((handler) => handler(view, from, to, insert, plain));
    if (!handled) view.dispatch(plain());
}

// The page of the test has no layout, so the editor is told that the drop is at the start.
function drop(view: EditorView, data: DataTransfer): DragEvent {
    vi.spyOn(view, "posAtCoords").mockReturnValue(0);
    const event = new DragEvent("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: data });
    view.contentDOM.dispatchEvent(event);
    return event;
}

// The language is loaded after the text is shown.
const colored = (view: EditorView) =>
    vi.waitFor(() => expect(view.state.facet(language)).not.toBeNull());

afterEach(async () => {
    for (const editor of opened.splice(0)) await editor.destroy();
    document.body.replaceChildren();
});

describe("the editor for code", () => {
    it.each([
        ["    names = []", 14, "    names = []\n    "],
        ["\tnames = []", 11, "\tnames = []\n\t"],
        ["    a()", 0, "\n    a()"],
        ["for bed in (beds)", 12, "for bed in (\nbeds)"],
    ])("keeps the indent of the line on Enter in %j at %i", async (text, at, wanted) => {
        const { view, text: now } = await open(text);
        view.dispatch({ selection: { anchor: at } });
        key(view, "Enter");
        expect(now()).toBe(wanted);
    });

    it("adds one line alone on Shift+Enter between brackets", async () => {
        const { view, text } = await open("x = {}  ");
        view.dispatch({ selection: { anchor: 5 } });
        key(view, "Enter", { shiftKey: true });
        expect(text()).toBe("x = {\n}  ");
    });

    it.each([
        ["a line of blanks", "if a:\n    ", 9, "if a:\n    \n    "],
        ["the middle of a line", "def a():", 3, "def a():\n"],
    ])("adds one line under %s on Ctrl+Enter", async (_, text, at, wanted) => {
        const { view, text: now } = await open(text);
        await colored(view);
        view.dispatch({ selection: { anchor: at } });
        key(view, "Enter", { ctrlKey: true });
        expect(now()).toBe(wanted);
        expect(view.state.selection.main.head).toBe(wanted.length);
    });

    it.each([
        ["a tab", "if a:\n\tb\n", "\t"],
        ["2 spaces", "if a:\n  b\n    c\n", "  "],
        ["4 spaces", "if a:\n    b\n        c\n", "    "],
        ["no indent yet", "a\nb\n", "    "],
        ["4 spaces and doc comments", "a:\n    b\n     * c\n     * d\n     * e\n", "    "],
        ["2 spaces and doc comments", "a:\n  b\n   * c\n   * d\n   * e\n    f\n", "  "],
        ["4 spaces and one stray line", "a:\n    b\n  - c\n    d\n    e\n    f\n", "    "],
    ])("moves the chosen lines by the indent of a file with %s", async (_, body, unit) => {
        const { view, text } = await open(`x\ny\n${body}`);
        view.dispatch({ selection: { anchor: 0, head: 3 } });
        key(view, "Tab");
        expect(text()).toBe(`${unit}x\n${unit}y\n${body}`);
        key(view, "Tab", { shiftKey: true });
        expect(text()).toBe(`x\ny\n${body}`);
    });

    it("writes a bracket alone", async () => {
        const { view, text } = await open("");
        type(view, "(");
        expect(text()).toBe("(");
    });

    it("closes no tag in a page", async () => {
        const { view, text } = await open("<b", "index.html");
        await colored(view);
        view.dispatch({ selection: { anchor: 2 } });
        type(view, ">");
        expect(text()).toBe("<b>");
    });

    it("chooses all with Ctrl+A", async () => {
        const { view } = await open("one\ntwo\n");
        key(view, "a", { ctrlKey: true });
        expect(view.state.selection.main).toMatchObject({ from: 0, to: 8 });
    });

    it("makes a comment with Ctrl+/ in the language of the file", async () => {
        const { view, text } = await open("beds = 3\n");
        await colored(view);
        key(view, "/", { ctrlKey: true });
        expect(text()).toBe("# beds = 3\n");
    });

    it("makes no comment in a file without a language", async () => {
        const { view, text } = await open("beans\n", "seed order.txt");
        expect(toggleComment(view)).toBe(false);
        expect(text()).toBe("beans\n");
    });

    it("opens the search with Ctrl+F", async () => {
        const { view, parent } = await open("beds\n");
        key(view, "f", { ctrlKey: true });
        expect(parent.querySelector(".cm-search")).not.toBeNull();
    });

    it("takes no letter in a file that is read-only", async () => {
        const { view, text } = await open("beds\n", "water.py", {}, "too large");
        type(view, "x");
        key(view, "Enter");
        key(view, "Tab");
        expect(text()).toBe("beds\n");
    });

    it("inserts no text of a dropped file", async () => {
        const { view, text } = await open("beds\n");
        const data = new DataTransfer();
        data.items.add(new File(["rain"], "rain.txt", { type: "text/plain" }));
        expect(drop(view, data).defaultPrevented).toBe(true);
        // A file is read after the drop.
        await new Promise((done) => setTimeout(done, 100));
        expect(text()).toBe("beds\n");
    });

    it("takes chosen text that is dropped", async () => {
        const { view, text } = await open("beds\n");
        const data = new DataTransfer();
        data.setData("Text", "rain ");
        drop(view, data);
        expect(text()).toBe("rain beds\n");
    });

    it("numbers the lines and turns the help of a keyboard off", async () => {
        const { view, parent } = await open("a\nb\n");
        expect(parent.querySelector(".cm-lineNumbers")).not.toBeNull();
        expect(view.contentDOM.getAttribute("spellcheck")).toBe("false");
        expect(view.contentDOM.getAttribute("autocorrect")).toBe("off");
        expect(view.contentDOM.getAttribute("autocapitalize")).toBe("off");
    });

    it("tells a wrapped line where its indent ends", async () => {
        const { parent } = await open("def a():\n    return 1\n");
        const lines = parent.querySelectorAll<HTMLElement>(".cm-line");
        expect(lines[0].getAttribute("style")).toBeNull();
        expect(lines[1].getAttribute("style")).toContain("--code-indent: 4ch");
    });

    it("saves only what was typed", async () => {
        const changed = vi.fn();
        const { view, editor, onDisk } = await open("a = 1  \n\nb", "water.py", { changed });
        view.dispatch({ selection: { anchor: 5 } });
        type(view, "0");
        await editor.flush();
        expect(await onDisk()).toBe("a = 10  \n\nb");
        expect(changed).toHaveBeenCalledTimes(1);
    });

    it("takes new text from the disk and does not save it back", async () => {
        const { api, editor, text } = await open("one\n");
        api.changeOnDisk(FakeApi.REPO_ID, "water.py", "two\n");
        const save = vi.spyOn(api, "saveDocument");
        await editor.changedOnDisk(["water.py"], "Outside");
        await editor.flush();
        expect(text()).toBe("two\n");
        expect(save).not.toHaveBeenCalled();
    });

    it("keeps the text of the disk on Undo", async () => {
        const { api, editor, view, text } = await open("one\n");
        api.changeOnDisk(FakeApi.REPO_ID, "water.py", "two\n");
        await editor.changedOnDisk(["water.py"], "Outside");
        key(view, "z", { ctrlKey: true });
        expect(text()).toBe("two\n");
    });

    it("saves under the new name, with the colors of that name", async () => {
        const { api, editor, view, onDisk } = await open("a\n", "notes.txt");
        view.dispatch({ changes: { from: 1, insert: "b" } });
        const renamed = api
            .renameEntry(FakeApi.REPO_ID, "notes.txt", "notes.py")
            .then(() => "notes.py");
        expect(await editor.follow(renamed)).toBe(true);
        expect(editor.path).toBe("notes.py");
        expect(await onDisk("notes.py")).toBe("ab\n");
        await colored(view);
    });

    it("gives the text away when the last save fails", async () => {
        const lost = vi.fn();
        const { api, editor, view } = await open("one\n", "water.py", { lost });
        api.saveDocument = async () => {
            throw "disk full";
        };
        view.dispatch({ changes: { from: 3, insert: " two" } });
        await editor.destroy();
        expect(lost).toHaveBeenCalledExactlyOnceWith("one two\n");
    });
});

describe("the colors in the editor", () => {
    it.each([
        ["water.py", "def thirsty(beds):\n    pass\n", "thirsty", "water"],
        ["beds.json", '{ "name": "North" }', '"name"', "leaf"],
        ["labels.mjs", "class Labels {\n    static print(bed) {}\n}\n", "print", "water"],
    ])("colors the names in %s", async (path, text, word, color) => {
        const { view, parent } = await open(text, path);
        await colored(view);

        await vi.waitFor(() => {
            const span = [...parent.querySelectorAll(".cm-line span")].find(
                (one) => one.textContent === word,
            );
            expect(CodeColorProbe.of(span)).toBe(`var(--color-${color})`);
        });
    });
});
