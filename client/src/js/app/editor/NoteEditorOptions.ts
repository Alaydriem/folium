import type { ViewUpdate } from "@codemirror/view";
import type { FileImporter } from "../files/FileImporter";
import type { LoadedPages } from "../outside/LoadedPages";
import type { Overlays } from "../overlay/Overlays";
import type { PickerChip } from "../search/PickerManager";
import type { Api } from "../services/Api";
import type { EditorHost } from "./EditorHost";
import type { PickerState } from "./PickerState";
import type { RemoteImages } from "./RemoteImages";

export interface NoteEditorOptions {
    api: Api;
    importer: FileImporter;
    repoId: string;
    host: EditorHost;
    // Where the editor goes, and the layer over it that holds the live pages.
    parent: HTMLElement;
    layer: HTMLElement;
    remote: RemoteImages;
    // The pages that a click loaded, for a file whose pages wait for one.
    pages?: LoadedPages;
    showMarks?: boolean;
    overlays?: Overlays;
    picker?: (state: PickerState | null) => void;
    // Opens the whole search with the words typed after `[[`. Without it the list has no row for it.
    oneverything?: (query: string) => void;
    // True where `[[` opens the whole search at once, with no list.
    atOnce?: () => boolean;
    // Opens the picker of links and artifacts. Without it there is no key and no menu entry.
    // `atEnd` writes the choice under all the text, for a note with no cursor placed in it.
    openPicker?: (
        start: PickerChip,
        given?: string,
        atEnd?: boolean,
        // The choice takes the place of the selected link, and reads as `words` where given.
        over?: { words?: string },
    ) => void;
    // The text changed, by typing or from the disk.
    changed?: () => void;
    // The parts of the text that are selected. Empty when the last one goes.
    selected?: (parts: string[]) => void;
    // The text, the selection or the layout changed.
    format?: (update: ViewUpdate) => void;
    // False when a save failed, true when one worked.
    saved?: (ok: boolean) => void;
    // True while the note holds edits that are not on disk.
    waiting?: (waiting: boolean) => void;
    // The note was gone, and the edits brought it back.
    restored?: () => void;
    // A merge put the other text in a second file, at this path.
    keptBeside?: (path: string) => void;
    // The text of a closed note whose last save failed. Nothing else holds it any more.
    lost?: (text: string) => void;
    failed?: (message: string) => void;
    // The first heading was the name of the file, and the person gave it these words.
    heading?: (name: string) => void;
}
