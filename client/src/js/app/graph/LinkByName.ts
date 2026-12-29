import { NewNote } from "../editor/NewNote";
import type { Overlays } from "../overlay/Overlays";
import type { PickerChoice } from "../search/PickerChoice";
import type { Api } from "../services/Api";
import { AtlasKey } from "./AtlasKey";
import type { PictureSource } from "./PictureSource";

/** Adds a link from a note of a picture to another one. */
export class LinkByName {
    constructor(
        private readonly manager: PictureSource,
        private readonly overlays: Overlays,
    ) {}

    // False with a word to the person for two notes of two notebooks.
    allowed(from: string, to: string): boolean {
        if (this.manager.linkable(from, to)) return true;
        this.overlays.toast.show("Links work inside one notebook.");
        return false;
    }

    // What the picker gave for a note of the picture. A new note is made beside it first.
    // `shows` tells whether the picture has the linked note now.
    async take(
        from: string,
        choice: PickerChoice,
        api: Api,
        shows: (to: string) => boolean | Promise<boolean> = () => true,
    ): Promise<void> {
        const { id, path } = this.manager.noteOf(from);
        let target: string;
        if (choice.kind === "hit") target = choice.hit.path;
        else {
            const asked = { api, repoId: id, notePath: path, name: choice.name };
            const made = await NewNote.make(asked, (message) => this.overlays.toast.show(message));
            if (!made) return;
            target = made.path;
        }
        const to = this.manager.nodeOf(AtlasKey.of(id, target));
        if ((await this.add(from, to)) && !(await shows(to))) {
            this.overlays.toast.show("Linked. That note is not in this view.");
        }
    }

    // False after a word to the person.
    async add(from: string, to: string): Promise<boolean> {
        try {
            await this.manager.link(from, to);
            return true;
        } catch {
            this.overlays.toast.show("Could not add the link");
            return false;
        }
    }
}
