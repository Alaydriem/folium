import { syntaxTree } from "@codemirror/language";
import { expect, vi } from "vitest";
import type { NoteEditorOptions } from "../../js/app/editor/NoteEditorOptions";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";

/** A made-up note with a table, open in an editor. */
export const TABLE = "| Plant | Bed |\n| --- | --- |\n| Bean | North |\n| Leek | South |";
export const NOTE = `Beds\n\n${TABLE}\n\nEnd`;

export class Table {
    private constructor(readonly note: OpenNote) {}

    static async with(
        text = NOTE,
        options: Partial<NoteEditorOptions> = {},
        api?: FakeApi,
    ): Promise<Table> {
        document.body.replaceChildren();
        const note = await OpenNote.with(text, options, api);
        // A busy machine parses the note a moment later.
        const { view } = note.editor;
        await vi.waitFor(() => expect(syntaxTree(view.state).length).toBe(view.state.doc.length));
        return new Table(note);
    }

    get dom(): HTMLElement {
        return this.note.editor.view.contentDOM;
    }

    get field(): HTMLTextAreaElement | null {
        return this.dom.querySelector("textarea");
    }

    text(): string {
        return this.note.text();
    }

    cell(row: number, column: number): HTMLElement {
        return this.dom.querySelector(`[data-row="${row}"][data-column="${column}"]`)!;
    }

    // Where the open cell is, as row and column.
    at(): [number, number] | null {
        const cell = this.field?.closest<HTMLElement>("[data-row]");
        return cell ? [Number(cell.dataset.row), Number(cell.dataset.column)] : null;
    }

    click(row: number, column: number): void {
        this.press(this.cell(row, column));
    }

    press(element: Element): void {
        element.dispatchEvent(
            new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }),
        );
    }

    // Puts the text in the field as a keyboard does: the whole value, then the event.
    write(value: string): void {
        const field = this.field!;
        field.value = value;
        field.setSelectionRange(value.length, value.length);
        field.dispatchEvent(new Event("input", { bubbles: true }));
    }

    key(key: string, modifiers: Partial<KeyboardEventInit> = {}): void {
        this.field!.dispatchEvent(
            new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers }),
        );
    }

    async sync(text: string): Promise<void> {
        await this.note.editor.flush();
        this.note.api.changeOnDisk(FakeApi.REPO_ID, OpenNote.PATH, text);
        await this.note.editor.changedOnDisk([OpenNote.PATH], "Sync");
    }

    head(): number {
        return this.note.editor.view.state.selection.main.head;
    }

    paste(data: { text?: string; files?: File[] }): void {
        const event = new Event("paste", { bubbles: true, cancelable: true });
        Object.defineProperty(event, "clipboardData", {
            value: {
                files: data.files ?? [],
                getData: (type: string) => (type === "text/plain" ? (data.text ?? "") : ""),
            },
        });
        this.field!.dispatchEvent(event);
    }
}
