import { FlushRegistry } from "../../components/shell/FlushRegistry";
import { NoteEditor } from "../../js/app/editor/NoteEditor";
import type { NoteEditorOptions } from "../../js/app/editor/NoteEditorOptions";
import { RemoteImages } from "../../js/app/editor/RemoteImages";
import { FileImporter } from "../../js/app/files/FileImporter";
import { Overlays } from "../../js/app/overlay/Overlays";
import { FakeApi } from "../fake_api";

/** An editor on a made-up note, in the page of the test. */
export class OpenNote {
    static readonly PATH = "Sample.md";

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
        return new OpenNote(editor, api);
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
