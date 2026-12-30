import { undo } from "@codemirror/commands";
import type { BlockInfo } from "@codemirror/view";
import { tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmbedArrow } from "../../js/app/editor/EmbedArrow";
import { FormatBarState } from "../../js/app/editor/FormatBarState";
import { Menu, type MenuEntry } from "../../js/app/overlay/Menu";
import type { Overlays } from "../../js/app/overlay/Overlays";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";

const PICTURE = "[[leaf.png]]";
const PAGE = "[[Bed plan.html]]";

interface Setup {
    readOnly?: boolean;
    options?: Parameters<typeof OpenNote.with>[1];
}

async function open(text: string, { readOnly, options }: Setup = {}): Promise<OpenNote> {
    const api = new FakeApi();
    api.changeOnDisk(FakeApi.REPO_ID, ".attachments/leaf.png", "made-up picture");
    api.changeOnDisk(FakeApi.REPO_ID, "Bed plan.html", "<p>Mint</p>");
    // The picture of the marks in running text.
    api.changeOnDisk(FakeApi.REPO_ID, "leaf.png", "made-up picture");
    if (readOnly) {
        const whole = api.openDocument.bind(api);
        api.openDocument = async (repo, path) => ({
            ...(await whole(repo, path)),
            read_only: "This note cannot be changed.",
        });
    }
    const note = await OpenNote.with(text, options, api);
    note.focus();
    // The page of the test tells of a new selection at once, and the editor cannot take that.
    vi.spyOn(note.editor.view, "focus").mockImplementation(() => {});
    return note;
}

const pictures = (note: OpenNote) => [
    ...note.editor.view.contentDOM.querySelectorAll<HTMLElement>(".cm-image"),
];
const pages = () => [...document.body.querySelectorAll<HTMLElement>(".cm-page")];

const press = (element: Element) => {
    const init = { bubbles: true, cancelable: true, button: 0 };
    element.dispatchEvent(new MouseEvent("mousedown", init));
    element.dispatchEvent(new MouseEvent("click", init));
};

const chosen = (note: OpenNote) => {
    const { from, to } = note.editor.view.state.selection.main;
    return note.editor.view.state.sliceDoc(from, to);
};

const removeButton = (element: ParentNode) =>
    element.querySelector<HTMLButtonElement>('[aria-label="Remove from note"]');

async function card(count: number): Promise<HTMLElement[]> {
    await vi.waitFor(() => expect(pages().filter((page) => page.firstChild)).toHaveLength(count));
    return pages();
}

afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
});

describe("a picture on its own line", () => {
    const TEXT = `Rake\n${PICTURE}\nHose`;

    it("is selected by a click, with its line as the selection and no text shown", async () => {
        const note = await open(TEXT);
        press(pictures(note)[0]);
        expect(chosen(note)).toBe(PICTURE);
        expect(pictures(note)[0].classList.contains("cm-selected")).toBe(true);
        expect(removeButton(pictures(note)[0])).not.toBeNull();
        expect(note.editor.view.focus).toHaveBeenCalled();
        const lines = [...note.editor.view.contentDOM.querySelectorAll(".cm-line")];
        expect(lines.map((line) => line.textContent)).toEqual(["Rake", "", "Hose"]);
    });

    it.each(["Delete", "Backspace"])("goes with its whole line on %s, and Undo", async (key) => {
        const note = await open(TEXT);
        press(pictures(note)[0]);
        note.key(key);
        expect(note.text()).toBe("Rake\nHose");
        expect(note.editor.view.state.selection.main).toMatchObject({ from: 5, to: 5 });
        undo(note.editor.view);
        expect(note.text()).toBe(TEXT);
    });

    it.each([
        [`${PICTURE}\nHose`, "Hose", 0],
        [`Rake\n${PICTURE}`, "Rake", 4],
        [PICTURE, "", 0],
        [`Rake\n${PICTURE}\n`, "Rake\n", 5],
        [`Rake\n\n${PICTURE}\n\nHose`, "Rake\n\n\nHose", 6],
    ])("leaves no new empty line in %j", async (text, left, cursor) => {
        const note = await open(text);
        press(pictures(note)[0]);
        note.key("Delete");
        expect(note.text()).toBe(left);
        expect(note.editor.view.state.selection.main.head).toBe(cursor);
    });

    it("goes with the button in its corner and the file stays", async () => {
        const note = await open(TEXT);
        press(pictures(note)[0]);
        await vi.waitFor(() => expect(removeButton(pictures(note)[0])).not.toBeNull());
        removeButton(pictures(note)[0])!.click();
        expect(note.text()).toBe("Rake\nHose");
        await note.editor.flush();
        expect(await note.onDisk()).toBe("Rake\nHose");
        const file = await note.api.openDocument(FakeApi.REPO_ID, ".attachments/leaf.png");
        expect(file.text).toBe("made-up picture");
    });

    it("is let go by Escape, an arrow key and a new place in the text", async () => {
        for (const key of ["Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]) {
            const note = await open(TEXT);
            press(pictures(note)[0]);
            note.key(key);
            expect(note.editor.view.state.selection.main.empty, key).toBe(true);
            expect(note.editor.view.dom.querySelector(".cm-selected")).toBeNull();
            expect(removeButton(note.editor.view.dom)).toBeNull();
        }
        const note = await open(TEXT);
        press(pictures(note)[0]);
        note.select(1);
        expect(note.editor.view.dom.querySelector(".cm-selected")).toBeNull();
    });

    it("tells no selected words and opens no format bar", async () => {
        const selected = vi.fn();
        const note = await open(TEXT, { options: { selected } });
        const bar = new FormatBarState(note.editor.view, note.editor.menu!);
        let shown = false;
        bar.view.subscribe((view) => (shown = view.shown));
        press(pictures(note)[0]);
        bar.update({ selectionSet: true });
        expect(shown).toBe(false);
        expect(selected.mock.calls.flatMap(([parts]) => parts)).toEqual([]);
        note.select(0, 4);
        bar.update({ selectionSet: true });
        expect(shown).toBe(true);
        expect(selected).toHaveBeenLastCalledWith(["Rake"]);
        bar.destroy();
    });

    it("is the only one selected when the file is there two times", async () => {
        const note = await open(`${PICTURE}\nRake\n${PICTURE}\nHose`);
        press(pictures(note)[1]);
        expect(pictures(note).map((p) => p.classList.contains("cm-selected"))).toEqual([
            false,
            true,
        ]);
        note.key("Delete");
        expect(note.text()).toBe(`${PICTURE}\nRake\nHose`);
    });
});

describe("a page that is just made", () => {
    it("stays out of sight until it lies over its room", async () => {
        const note = await open(`Rake\n${PAGE}`);
        const [first] = await card(1);
        await vi.waitFor(() => expect(first.style.visibility).toBe("visible"));
        // From here on the editor measures nothing, so nothing gets a place.
        vi.spyOn(note.editor.view, "requestMeasure").mockImplementation(() => {});
        const { view } = note.editor;
        const place = vi.mocked(view.requestMeasure);
        view.dispatch({ changes: { from: view.state.doc.length, insert: `\n${PAGE}` } });
        // One measure finds the second room, and asks for its page.
        for (const [call] of [...place.mock.calls]) call?.write?.(call.read(view), view);
        const made = await card(2);
        expect(made[1].style.visibility).toBe("hidden");
    });
});

describe("arrow up and down", () => {
    // Line 1 is text, 2 and 3 are embeds, 4 is text.
    const TEXT = `Rake\n${PICTURE}\n${PAGE}\nHose`;

    const walk = async (text: string, start: number, key: string, presses: number) => {
        // The card of an earlier walk would count.
        document.body.replaceChildren();
        const note = await open(text);
        if (text.includes(PAGE)) await card(1);
        note.select(start);
        const seen: string[] = [];
        for (let press = 0; press < presses; press += 1) {
            note.key(key);
            const { main } = note.editor.view.state.selection;
            seen.push(main.empty ? `at ${main.head}` : chosen(note));
        }
        return seen;
    };

    it("stops at each embed one time, down and up", async () => {
        const hose = TEXT.indexOf("Hose");
        expect(await walk(TEXT, 2, "ArrowDown", 3)).toEqual([PICTURE, PAGE, `at ${hose}`]);
        expect(await walk(TEXT, hose, "ArrowUp", 3)).toEqual([PAGE, PICTURE, "at 4"]);
    });

    it("ends the selection at the edge of the note", async () => {
        expect(await walk(`Rake\n${PICTURE}`, 0, "ArrowDown", 2)).toEqual([PICTURE, "at 17"]);
        expect(await walk(`${PICTURE}\nRake`, 13, "ArrowUp", 2)).toEqual([PICTURE, "at 0"]);
    });

    it("leaves the key to the editor elsewhere", async () => {
        const note = await open(`Rake\nSow\n\`\`\`\n${PICTURE}\n\`\`\``);
        const { view } = note.editor;
        const target = (anchor: number, head = anchor) => {
            note.select(anchor, head);
            return EmbedArrow.target(view.state, 1);
        };
        // A text line next, a selection of words, and a line of code that looks like an embed.
        expect(target(1)).toBeNull();
        expect(target(0, 4)).toBeNull();
        expect(target(view.state.doc.line(3).from)).toBeNull();
    });

    it("goes row by row through a wrapped line first", async () => {
        const note = await open(TEXT);
        const { view } = note.editor;
        // The line "Rake" as two rows: "Ra" over "ke".
        vi.spyOn(view, "coordsAtPos").mockImplementation((at) => {
            const top = at < 2 ? 0 : 20;
            return { left: 0, right: 0, top, bottom: top + 20 };
        });
        note.select(1);
        note.key("ArrowDown");
        expect(chosen(note)).not.toBe(PICTURE);
        note.select(3);
        note.key("ArrowDown");
        expect(chosen(note)).toBe(PICTURE);
    });

    it("hides the caret while an embed is selected", async () => {
        const note = await open(TEXT);
        const marked = () => note.editor.view.dom.classList.contains("cm-embed-chosen");
        press(pictures(note)[0]);
        expect(marked()).toBe(true);
        note.select(0);
        expect(marked()).toBe(false);
    });
});

describe("a picture inside a line of text", () => {
    const MARK = "![leaf](leaf.png)";
    const TEXT = `Rake ${MARK} the ${MARK} beds`;

    it("is selected by a click, and Delete removes only its mark", async () => {
        const note = await open(TEXT);
        press(pictures(note)[1]);
        expect(chosen(note)).toBe(MARK);
        expect(note.editor.view.state.selection.main.from).toBe(TEXT.lastIndexOf(MARK));
        expect(pictures(note).map((p) => p.classList.contains("cm-selected"))).toEqual([
            false,
            true,
        ]);
        note.key("Delete");
        expect(note.text()).toBe(`Rake ${MARK} the  beds`);
    });
});

describe("a page in a note", () => {
    const TEXT = `Rake\n${PAGE}\nHose`;

    it("is selected by the first click on its cover, and then lets clicks through", async () => {
        const note = await open(TEXT);
        const [page] = await card(1);
        const cover = page.querySelector<HTMLButtonElement>(".cover")!;
        press(cover);
        expect(chosen(note)).toBe(PAGE);
        await vi.waitFor(() => expect(page.classList.contains("cm-selected")).toBe(true));
    });

    it("is selected by a click on the free part of its head, not by its buttons", async () => {
        const note = await open(TEXT);
        const [page] = await card(1);
        press(page.querySelector('[aria-label="Reload"]')!);
        expect(chosen(note)).toBe("");
        press(page.querySelector(".handle")!);
        expect(chosen(note)).toBe("");
        press(page.querySelector(".title")!);
        expect(chosen(note)).toBe(PAGE);
    });

    it("goes with its button", async () => {
        const note = await open(TEXT);
        const [page] = await card(1);
        press(page.querySelector(".cover")!);
        removeButton(page)!.click();
        expect(note.text()).toBe("Rake\nHose");
    });

    it("has one card for each line when the file is there two times", async () => {
        const note = await open(`${PAGE}\nRake\n${PAGE}\nHose`);
        const [first, second] = await card(2);
        press(second.querySelector(".cover")!);
        await vi.waitFor(() => expect(second.classList.contains("cm-selected")).toBe(true));
        expect(first.classList.contains("cm-selected")).toBe(false);
        note.key("Delete");
        expect(note.text()).toBe(`${PAGE}\nRake\nHose`);
        expect(first.isConnected).toBe(true);
    });

    it("keeps the card of the second when the first one is removed", async () => {
        const note = await open(`${PAGE}\nRake\n${PAGE}\nHose`);
        const [first, second] = await card(2);
        press(first.querySelector(".cover")!);
        note.key("Delete");
        expect(first.isConnected).toBe(false);
        expect(second.isConnected).toBe(true);
    });
});

describe("the menu of a picture or a page", () => {
    const opened: MenuEntry[][] = [];
    const overlays = {
        contextMenu: {
            open: (_event: Event, _title: string, entries: MenuEntry[]) => {
                opened.push(entries);
                return 1;
            },
        },
    } as unknown as Overlays;
    const items = () => opened.at(-1)!.filter(Menu.isItem);
    const menu = (element: Element) =>
        element.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));

    afterEach(() => (opened.length = 0));

    it("selects it and offers to remove it beside the entries for text", async () => {
        const note = await open(`Rake\n${PICTURE}`, { options: { overlays } });
        menu(pictures(note)[0]);
        expect(chosen(note)).toBe(PICTURE);
        expect(items().map((item) => item.label)).toEqual(
            expect.arrayContaining(["Cut", "Copy", "Paste", "Remove from note"]),
        );
        const remove = items().find((item) => item.label === "Remove from note")!;
        remove.pick!(remove);
        expect(note.text()).toBe("Rake");
    });

    it("comes also from a page", async () => {
        await open(`Rake\n${PAGE}`, { options: { overlays } });
        const [page] = await card(1);
        menu(page.querySelector(".cover")!);
        expect(items().map((item) => item.label)).toContain("Remove from note");
    });
});

describe("a note that is read only", () => {
    it("is not changed by a key, a button or the menu", async () => {
        const text = `${PICTURE}\n${PAGE}`;
        const opened: MenuEntry[][] = [];
        const overlays = {
            contextMenu: {
                open: (_e: Event, _t: string, entries: MenuEntry[]) => opened.push(entries),
            },
        } as unknown as Overlays;
        const note = await open(text, { readOnly: true, options: { overlays } });
        const [page] = await card(1);
        press(pictures(note)[0]);
        note.key("Delete");
        note.key("Backspace");
        expect(removeButton(note.editor.view.dom)).toBeNull();
        pictures(note)[0].dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
        expect(
            opened
                .flat()
                .filter(Menu.isItem)
                .map((item) => item.label),
        ).not.toContain("Remove from note");
        press(page.querySelector(".cover")!);
        expect(chosen(note)).toBe(PAGE);
        await vi.waitFor(() => expect(page.classList.contains("cm-selected")).toBe(true));
        expect(removeButton(page)).toBeNull();
        expect(note.text()).toBe(text);
    });
});

describe("a picture or a page that is dragged", () => {
    const TEXT = `Rake\n${PICTURE}\nHose\nSow`;
    // The page of the test has no layout, so each line of the text is given this height.
    const LINE = 20;

    const send = (target: EventTarget, type: string, y: number, pointerType = "mouse") => {
        const init = { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: y };
        target.dispatchEvent(
            Object.assign(new MouseEvent(type, init), { pointerId: 1, pointerType }),
        );
    };

    function layout(note: OpenNote): void {
        const { view } = note.editor;
        const block = (number: number) => {
            const { from, to, length } = view.state.doc.line(number);
            const top = (number - 1) * LINE;
            return { from, to, length, top, bottom: top + LINE, height: LINE } as BlockInfo;
        };
        vi.spyOn(view, "documentTop", "get").mockReturnValue(0);
        vi.spyOn(view, "lineBlockAt").mockImplementation((at) =>
            block(view.state.doc.lineAt(at).number),
        );
        vi.spyOn(view, "lineBlockAtHeight").mockImplementation((height) =>
            block(Math.min(view.state.doc.lines, Math.max(1, Math.ceil(height / LINE)))),
        );
    }

    const target = (note: OpenNote) =>
        note.editor.view.dom.querySelector<HTMLElement>(".cm-move-target");

    it("shows where it goes, moves there, stays selected, and Undo brings it back", async () => {
        const note = await open(TEXT);
        layout(note);
        const box = pictures(note)[0];
        send(box, "pointerdown", 30);
        send(window, "pointermove", 32);
        expect(target(note)).toBeNull();
        send(window, "pointermove", 55);
        expect(target(note)!.hidden).toBe(false);
        expect(target(note)!.classList).toContain("cm-move-line");
        expect(target(note)!.style.top).toBe("60px");
        expect(note.text()).toBe(TEXT);

        send(window, "pointerup", 55);

        expect(note.text()).toBe(`Rake\nHose\n${PICTURE}\nSow`);
        expect(chosen(note)).toBe(PICTURE);
        expect(target(note)).toBeNull();
        undo(note.editor.view);
        expect(note.text()).toBe(TEXT);
    });

    it("shows no place where it is already, and Escape ends the drag", async () => {
        const note = await open(TEXT);
        layout(note);
        send(pictures(note)[0], "pointerdown", 30);
        send(window, "pointermove", 36);
        expect(target(note)!.hidden).toBe(true);
        send(window, "pointermove", 75);
        expect(target(note)!.hidden).toBe(false);
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        send(window, "pointerup", 75);
        expect(target(note)).toBeNull();
        expect(note.text()).toBe(TEXT);
    });

    it("moves with a finger only by its handle", async () => {
        const note = await open(TEXT);
        layout(note);
        const box = pictures(note)[0];
        send(box, "pointerdown", 30, "touch");
        send(window, "pointermove", 75, "touch");
        send(window, "pointerup", 75, "touch");
        expect(note.text()).toBe(TEXT);

        press(box);
        await tick();
        send(box.querySelector('[aria-label="Move"]')!, "pointerdown", 30, "touch");
        send(window, "pointermove", 75, "touch");
        send(window, "pointerup", 75, "touch");
        expect(note.text()).toBe(`Rake\nHose\nSow\n${PICTURE}`);
    });

    it("moves a page by the handle in its head", async () => {
        const note = await open(`Rake\n${PAGE}\nHose`);
        layout(note);
        const [page] = await card(1);
        send(page.querySelector('[aria-label="Move"]')!, "pointerdown", 30);
        send(window, "pointermove", 55);
        send(window, "pointerup", 55);
        expect(note.text()).toBe(`Rake\nHose\n${PAGE}`);
    });

    it("offers its controls under the mouse, before it is selected", async () => {
        const note = await open(TEXT);
        const box = pictures(note)[0];
        send(box, "pointerenter", 30);
        expect(box.querySelector('[aria-label="Move"]')).not.toBeNull();
        removeButton(box)!.click();
        expect(note.text()).toBe("Rake\nHose\nSow");
    });

    it("moves only its mark inside a line of text", async () => {
        const note = await open("Rake ![leaf](leaf.png) beds");
        const box = pictures(note)[0];
        press(box);
        expect(box.querySelector('[aria-label="Move"]')).toBeNull();
        send(box, "pointerdown", 5);
        expect(box.draggable).toBe(true);
        // jsdom has no drag, so the events carry a store of their own.
        const held = new Map<string, string>();
        const dataTransfer = {
            setData: (type: string, value: string) => held.set(type, value),
            get types() {
                return [...held.keys()];
            },
        };
        const drag = (element: Element, type: string) => {
            const event = new Event(type, { bubbles: true, cancelable: true });
            Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
            element.dispatchEvent(event);
        };
        vi.spyOn(note.editor.view, "posAtCoords").mockReturnValue(note.text().length);
        drag(box, "dragstart");
        drag(note.editor.view.contentDOM.querySelector(".cm-line")!, "drop");
        expect(note.text()).toBe("Rake  beds![leaf](leaf.png)");
    });
});

describe("an arrow beside a page that has no card", () => {
    it("goes into its line, where the text shows", async () => {
        const note = await open("Rake\n[[Gone.html]]\nHose");
        note.select(0);

        note.key("ArrowDown");

        const { main } = note.editor.view.state.selection;
        expect([main.from, main.to]).toEqual([5, 5]);
        expect(note.editor.view.contentDOM).toHaveTextContent("[[Gone.html]]");
    });
});
