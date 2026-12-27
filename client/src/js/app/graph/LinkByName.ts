import type { Overlays } from "../overlay/Overlays";
import type { GraphManager } from "./GraphManager";
import type { SceneNode } from "./SceneNode";

/** Adds a link to a note that the person names. */
export class LinkByName {
    constructor(
        private readonly manager: GraphManager,
        private readonly overlays: Overlays,
    ) {}

    // Adds at once only when exactly one note has that title. A guess is asked about first: the
    // first note with the title, or else the first whose title holds the words.
    async ask(from: string, notes: SceneNode[]): Promise<void> {
        const name = await this.overlays.prompt.ask({
            title: "Link to another note",
            value: "",
            action: "Add link",
        });
        const wanted = name?.trim().toLocaleLowerCase();
        if (!wanted) return;
        const titled = (node: SceneNode) => node.title.toLocaleLowerCase();
        const others = notes.filter((node) => node.path !== from);
        const exact = others.filter((node) => titled(node) === wanted);
        const to = exact[0] ?? others.find((node) => titled(node).includes(wanted));
        if (!to) this.overlays.toast.show("No note with that name");
        else if (exact.length === 1 || (await this.#meant(from, to, notes, exact.length > 1))) {
            await this.add(from, to.path);
        }
    }

    #meant(from: string, to: SceneNode, notes: SceneNode[], twice: boolean): Promise<boolean> {
        const source = notes.find((node) => node.path === from)?.title ?? from;
        const folder = to.folder ? `in ${to.folder}` : "at the top";
        const target = twice ? `${to.title} (${folder})` : to.title;
        return this.overlays.confirm.ask({
            title: "Link to another note",
            body: `Add a link to ${target} at the end of ${source}?`,
            action: "Add link",
        });
    }

    async add(from: string, to: string): Promise<void> {
        try {
            await this.manager.link(from, to);
        } catch {
            this.overlays.toast.show("Could not add the link");
        }
    }
}
