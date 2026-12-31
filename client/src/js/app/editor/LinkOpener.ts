import type { EditorView } from "@codemirror/view";
import { OutsideFile } from "../outside/OutsideFile";
import type { Overlays } from "../overlay/Overlays";
import type { Api } from "../services/Api";
import type { EditorHost } from "./EditorHost";
import { LinkAt } from "./LinkAt";
import type { LinkCache } from "./LinkCache";
import { NewNote } from "./NewNote";

/** Follows a link: to its note, to the web, or to a new note when there is none. */
export class LinkOpener {
    constructor(
        private readonly api: Api,
        private readonly repoId: string,
        private readonly notePath: string,
        private readonly links: LinkCache,
        private readonly host: EditorHost,
        private readonly overlays: () => Overlays | undefined,
        // Shows a heading of this note.
        private readonly here: (heading: string) => void,
    ) {}

    /**
     * A click on the text of a link. A link whose marks show is text to edit, so only Ctrl or Cmd
     * opens it then. True when the click was taken.
     */
    click(view: EditorView, event: MouseEvent): boolean {
        const element = (event.target as HTMLElement).closest?.(".cm-link");
        if (!element || event.button !== 0 || event.shiftKey) return false;
        const link = LinkAt.find(view.state, view.posAtDOM(element));
        if (!link) return false;
        const newTab = event.ctrlKey || event.metaKey;
        const editing =
            view.hasFocus &&
            view.state.selection.ranges.some(
                (range) => range.from <= link.to && range.to >= link.from,
            );
        if (editing && !newTab) return false;
        event.preventDefault();
        void this.follow(link, newTab, event);
        return true;
    }

    async follow(link: LinkAt, newTab: boolean, event?: MouseEvent): Promise<void> {
        if (link.web) return this.host.openWeb(link.raw);
        return this.followRaw(link.raw, newTab, event, link.label);
    }

    /** Follows a link of this note by its text. With an event, a name of many files asks which. */
    async followRaw(raw: string, newTab: boolean, event?: MouseEvent, label = raw): Promise<void> {
        const own = /^\[\[#([^\]|]+)/.exec(raw);
        if (own) return this.here(own[1]);
        const answer = await this.links.resolve(raw);
        if (answer.choices.length > 1 && event) {
            this.overlays()?.contextMenu.open(
                event,
                label,
                answer.choices.map((path) => ({
                    label: path.replace(/\.md$/, ""),
                    icon: "note" as const,
                    pick: () => this.#open(path, newTab, answer.heading),
                })),
            );
        } else if (answer.path) {
            this.#open(answer.path, newTab, answer.heading);
        } else if (answer.places.length > 0) {
            this.host.openPlaces?.(LinkOpener.#name(raw), answer.places, newTab);
        } else {
            await this.#make(raw, newTab);
        }
    }

    #open(path: string, newTab: boolean, heading: string | null): void {
        if (path === this.notePath && heading) {
            this.here(heading);
        } else if (
            path.endsWith(".md") ||
            (OutsideFile.is(this.repoId) && /\.(md|markdown)$/i.test(path))
        ) {
            this.host.openNote(path, { newTab, heading: heading ?? undefined });
        } else {
            this.host.openFile(path, newTab);
        }
    }

    // The name that a `[[name]]` asks for, with no folder.
    static #name(raw: string): string {
        const target = raw
            .replace(/^\[\[|\]\]$/g, "")
            .split("|")[0]
            .split("#")[0];
        return target.slice(target.lastIndexOf("/") + 1).trim();
    }

    async #make(raw: string, newTab: boolean): Promise<void> {
        // Only a `[[name]]` says which note to make, and only a notebook gets a new one.
        if (OutsideFile.is(this.repoId) || !raw.startsWith("[[")) return;
        const name = LinkOpener.#name(raw);
        if (!name) return;
        const slash = this.notePath.lastIndexOf("/");
        const folder = slash < 0 ? null : this.notePath.slice(0, slash);
        const yes = await this.overlays()?.confirm.ask({
            title: `New note “${name}”`,
            body: folder ? `in ${folder}` : "",
            action: "New note",
        });
        if (!yes) return;
        const asked = { api: this.api, repoId: this.repoId, notePath: this.notePath, name };
        const made = await NewNote.make(asked, (message) => this.overlays()?.toast.show(message));
        if (!made) return;
        this.links.clear();
        this.#open(made.path, newTab, null);
    }
}
