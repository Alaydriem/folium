import { afterAll } from "vitest";
import { FlushRegistry } from "../../components/shell/FlushRegistry";
import { NoteEditor } from "../../js/app/editor/NoteEditor";
import type { NoteEditorOptions } from "../../js/app/editor/NoteEditorOptions";
import { RemoteImages } from "../../js/app/editor/RemoteImages";
import { FileImporter } from "../../js/app/files/FileImporter";
import { Overlays } from "../../js/app/overlay/Overlays";
import { FakeApi } from "../fake_api";

// The page of the test tells of a moved selection inside the change that moved it, which the editor
// does not allow. A browser tells of it later, so the test says nothing.
const tell = document.dispatchEvent.bind(document);
const own = new WeakSet<Event>();
document.dispatchEvent = (event: Event) =>
    (event.type === "selectionchange" && !own.has(event)) || tell(event);

/** An editor on a made-up note, in the page of the test. */
export class OpenNote {
    static readonly PATH = "Sample.md";
    private static opened: NoteEditor[] = [];

    private constructor(
        readonly editor: NoteEditor,
        readonly api: FakeApi,
    ) {}

    static async with(
        text: string,
        options: Partial<NoteEditorOptions> = {},
        api = new FakeApi(),
    ): Promise<OpenNote> {
        api.changeOnDisk(FakeApi.REPO_ID, OpenNote.PATH, text);
        const parent = document.body.appendChild(document.createElement("div"));
        const layer = document.body.appendChild(document.createElement("div"));
        const editor = new NoteEditor({
            api,
            importer: new FileImporter(
                api,
                options.overlays ?? new Overlays(),
                new FlushRegistry(),
            ),
            repoId: FakeApi.REPO_ID,
            host: { openNote: () => {}, openFile: () => {}, openWeb: () => {} },
            parent,
            layer,
            remote: new RemoteImages(api),
            ...options,
        });
        editor.open(await api.openDocument(FakeApi.REPO_ID, OpenNote.PATH));
        OpenNote.opened.push(editor);
        return new OpenNote(editor, api);
    }

    // An editor that stays open keeps on working for the tests that follow.
    static async closeAll(): Promise<void> {
        for (const editor of OpenNote.opened.splice(0)) await editor.destroy();
        document.body.replaceChildren();
    }

    // Tells the page of a moved selection, as a browser does after the change.
    static selectionMoved(): void {
        const event = new Event("selectionchange");
        own.add(event);
        document.dispatchEvent(event);
    }

    text(): string {
        return this.editor.view.state.doc.toString();
    }

    async onDisk(): Promise<string> {
        return (await this.api.openDocument(FakeApi.REPO_ID, OpenNote.PATH)).text;
    }

    // The page of the test has no real focus; the editor is told that it has it.
    focus(): void {
        Object.defineProperty(this.editor.view, "hasFocus", { get: () => true });
    }

    select(anchor: number, head = anchor): void {
        this.editor.view.dispatch({ selection: { anchor, head } });
    }

    // Writes as the person does: the edit goes through the filter.
    type(insert: string): void {
        const { view } = this.editor;
        view.dispatch(view.state.replaceSelection(insert), { userEvent: "input.type" });
    }

    key(key: string, modifiers: Partial<KeyboardEventInit> = {}): void {
        this.editor.view.contentDOM.dispatchEvent(
            new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers }),
        );
    }
}

// The page of the test is taken down after the last test. With an editor still open in it, that
// goes on until the memory is full.
afterAll(() => OpenNote.closeAll());
