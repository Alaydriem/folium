import type { EditorView } from "@codemirror/view";
import { mount, unmount } from "svelte";
import EmbedCard from "../../../components/editor/EmbedCard.svelte";
import { PageChange } from "../../../components/library/PageChange";
import type { LoadedPages } from "../outside/LoadedPages";
import { OutsideFile } from "../outside/OutsideFile";
import type { EditorHost } from "./EditorHost";
import type { EmbedFrame } from "./EmbedFrame";
import type { EmbedCardTools } from "./EmbedCardTools";
import type { MediaSource } from "./MediaSource";

/**
 * The live pages of a note. They lie over the room that the text keeps for them, so a page that
 * scrolls away keeps its state. Only the 4 used last stay live.
 */
export class EmbedFrames {
    static readonly LIVE = 4;
    static readonly HEIGHT = 458;

    #frames = new Map<string, EmbedFrame>();
    #heights = new Map<string, number>();
    #count = 0;
    // The pages that are on their way, so that each is made once.
    #asked = new Set<string>();

    constructor(
        private readonly layer: HTMLElement,
        private readonly repoId: string,
        private readonly media: MediaSource,
        private readonly host: EditorHost,
        // Which of the pages with this file has its room there.
        private readonly ordinal: (view: EditorView, target: string, at: number) => number,
        private readonly made: (view: EditorView) => void,
        // What the card of a page offers, or null in a note that is only read.
        private readonly tools: (view: EditorView, card: HTMLElement) => EmbedCardTools | null,
        // Kept outside of the frames, which are closed and made again.
        private readonly pages?: LoadedPages,
    ) {}

    /** The live pages, with the place of each among those of its file. */
    cards(): EmbedFrame[] {
        return [...this.#frames.values()];
    }

    /** One page leaves the note: the later ones of its file keep their own frames. */
    removed(target: string, ordinal: number): void {
        this.#close(EmbedFrames.#key(target, ordinal));
        for (let next = ordinal + 1; ; next += 1) {
            const key = EmbedFrames.#key(target, next);
            const frame = this.#frames.get(key);
            if (!frame) return;
            this.#frames.delete(key);
            frame.ordinal = next - 1;
            this.#frames.set(EmbedFrames.#key(target, next - 1), frame);
        }
    }

    /** Closes the pages whose file is not there, so that one that comes back is made new. */
    drop(gone: (target: string) => boolean): void {
        for (const [key, frame] of [...this.#frames]) {
            if (gone(frame.target)) this.#close(key);
        }
    }

    /** Makes new the pages that a change of these files is seen in. The others stay live. */
    changed(view: EditorView, paths: string[]): void {
        const old = [...this.#frames].filter(([, frame]) => PageChange.affects(frame.path, paths));
        for (const [key] of old) this.#close(key);
        if (old.length > 0) this.place(view);
    }

    height(target: string): number {
        return this.#heights.get(target) ?? EmbedFrames.HEIGHT;
    }

    /** Puts each frame over its room. Call after each change of the view. */
    place(view: EditorView): void {
        view.requestMeasure({
            key: this,
            read: () => {
                const base = this.layer.getBoundingClientRect();
                return Array.from(
                    view.contentDOM.querySelectorAll<HTMLElement>("[data-embed]"),
                    (room) => ({
                        target: room.dataset.embed!,
                        ordinal: this.ordinal(view, room.dataset.embed!, view.posAtDOM(room)),
                        box: room.getBoundingClientRect(),
                        base,
                    }),
                );
            },
            write: (rooms) => {
                const shown = new Set<string>();
                for (const { target, ordinal, box, base } of rooms) {
                    const key = EmbedFrames.#key(target, ordinal);
                    shown.add(key);
                    const frame = this.#frames.get(key);
                    if (!frame) {
                        // A page that loads in a hidden note has no size to draw by. It is made
                        // when the note shows.
                        if (!this.layer.closest("[hidden]")) {
                            void this.#make(view, target, ordinal);
                        }
                        continue;
                    }
                    frame.seen = ++this.#count;
                    const style = frame.element.style;
                    style.visibility = "visible";
                    style.top = `${box.top - base.top}px`;
                    style.left = `${box.left - base.left}px`;
                    style.width = `${box.width}px`;
                }
                for (const [key, frame] of this.#frames) {
                    // The frame stays in the page, so what it holds is kept.
                    if (!shown.has(key)) frame.element.style.visibility = "hidden";
                }
                this.#trim(shown);
            },
        });
    }

    destroy(): void {
        for (const key of [...this.#frames.keys()]) this.#close(key);
    }

    async #make(view: EditorView, target: string, ordinal: number): Promise<void> {
        const key = EmbedFrames.#key(target, ordinal);
        if (this.#asked.has(key)) return;
        this.#asked.add(key);
        try {
            const path = await this.media.path(target);
            const element = document.createElement("div");
            element.className = "cm-page";
            // Without a place yet it would show for a moment at the top of the note.
            element.style.visibility = "hidden";
            this.layer.append(element);
            const card = mount(EmbedCard, {
                target: element,
                props: {
                    repoId: this.repoId,
                    path,
                    height: this.height(target),
                    pages: this.pages,
                    // A page of a file in no notebook has no tab of its own.
                    onexpand: OutsideFile.is(this.repoId)
                        ? undefined
                        : () => this.host.openFile(path, true),
                    onheight: (height: number) => this.#resize(view, target, height),
                    ...this.tools(view, element),
                },
            });
            this.#frames.set(key, {
                target,
                path,
                ordinal,
                element,
                close: () => {
                    void unmount(card);
                    element.remove();
                },
                seen: ++this.#count,
            });
            this.#asked.delete(key);
            this.made(view);
            this.place(view);
        } catch {
            // No such page: the note shows the text of the link. It is asked for again after the
            // files change.
        }
    }

    forget(): void {
        this.#asked.clear();
    }

    #resize(view: EditorView, target: string, height: number): void {
        this.#heights.set(target, height);
        for (const room of view.contentDOM.querySelectorAll<HTMLElement>("[data-embed]")) {
            if (room.dataset.embed === target) room.style.height = `${height}px`;
        }
        view.requestMeasure();
        this.place(view);
    }

    #trim(shown: Set<string>): void {
        const old = [...this.#frames]
            .filter(([key]) => !shown.has(key))
            .sort(([, a], [, b]) => a.seen - b.seen);
        while (this.#frames.size > EmbedFrames.LIVE && old.length > 0) {
            this.#close(old.shift()![0]);
        }
    }

    #close(key: string): void {
        this.#frames.get(key)?.close();
        this.#frames.delete(key);
    }

    static #key(target: string, ordinal: number): string {
        return `${ordinal}\n${target}`;
    }
}
