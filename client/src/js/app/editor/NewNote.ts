import type { EditorView } from "@codemirror/view";
import type { Api } from "../services/Api";
import { InsertChoice, type Place } from "./InsertChoice";
import { PasteHandler } from "./PasteHandler";

type Asked = { api: Api; repoId: string; notePath: string; name: string };

/** The note that a new link names. It is made first, and only then is the link written. */
export class NewNote {
    // A link reads these as other than the name.
    private static readonly SIGNS = /[[\]|#^]/;

    // A file name cannot hold these on one of the systems, and a dot at the start hides the file.
    private static readonly NO_FILE = /[?:"*<>/\\]|^\./;

    // Windows keeps these for its devices, with any ending, so no file can have them.
    private static readonly KEPT = /^(con|prn|aux|nul|(com|lpt)[1-9])\s*(\.|$)/i;

    // The made note in the folder of the one at `notePath`, with the name that a link must hold.
    // Null after a word to the person.
    static async make(
        { api, repoId, notePath, name }: Asked,
        failed: (message: string) => void,
    ): Promise<{ name: string; path: string; version: string } | null> {
        if (NewNote.SIGNS.test(name)) {
            failed("A name cannot hold [ ] | # or ^.");
            return null;
        }
        if (NewNote.NO_FILE.test(name)) {
            failed(
                'The note was not made. A name cannot hold ? : " * < > / \\ or start with a dot.',
            );
            return null;
        }
        if (NewNote.KEPT.test(name)) {
            failed(`Windows keeps the name “${name}” for itself. Choose another one.`);
            return null;
        }
        const slash = notePath.lastIndexOf("/");
        const folder = slash < 0 ? null : notePath.slice(0, slash);
        try {
            const { path, version } = await api.createNote(repoId, folder, name);
            // Another name than the one asked for, when that one was taken.
            const made = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
            return { name: made, path, version };
        } catch {
            failed("The note was not made. Try again.");
            return null;
        }
    }

    // What stands between the brackets of the link that opens the made note, and no other, from
    // the note at `notePath`. Null after a word to the person.
    static async target(
        { api, repoId, notePath }: Asked,
        path: string,
        failed: (message: string) => void,
    ): Promise<string | null> {
        try {
            return (await api.linkTo(repoId, notePath, path)).slice(2, -2);
        } catch {
            failed("The note was made, but no link was written.");
            return null;
        }
    }

    /** Makes the note and writes its link at `at`, wherever that is by then. */
    static async write(
        view: EditorView,
        asked: Asked,
        at: Place,
        failed: (message: string) => void,
    ): Promise<void> {
        const paste = PasteHandler.of(view.state);
        if (!paste) return;
        const kept = paste.keep(at);
        let target: string | null;
        try {
            const made = await NewNote.make(asked, failed);
            target = made && (await NewNote.target(asked, made.path, failed));
        } finally {
            paste.release(kept);
        }
        if (target === null) return;
        const place = kept.place;
        if (paste.closed || typeof place === "string") {
            failed("The note was made, but no link was written.");
            return;
        }
        const choice = { kind: "new" as const, name: target };
        InsertChoice.write(view, place, choice, at.words, kept.moved);
    }
}
