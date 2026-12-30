import type { EditorView } from "@codemirror/view";
import { LinkFormat } from "./LinkFormat";

/** Makes a link of a folium address that is pasted. The language knows only other addresses. */
export class FoliumPaste {
    private static readonly ADDRESS = /^folium:\/\/\S+$/i;
    private static readonly FILE = /^folium:\/\/notebook\/[^/]+\/[af]\/(?:[^/]+\/)*([^/]+)$/i;
    // The start of a link, whose address the person pastes by hand.
    private static readonly OPEN = /(?:\]\(\s*<?|<|^\s*\[[^\]]+\]:\s*)$/;

    /** False when the address must go in as it is. */
    static into(view: EditorView, address: string): boolean {
        if (!FoliumPaste.ADDRESS.test(address)) return false;
        const { state } = view;
        const words = LinkFormat.words(state);
        if (words) {
            const { from, to, text } = words;
            view.dispatch({
                changes: { from, to, insert: `[${text}](${address})` },
                userEvent: "input.paste",
                scrollIntoView: true,
            });
            return true;
        }
        const name = FoliumPaste.#name(address);
        if (!name || !state.selection.main.empty || !LinkFormat.can(state)) return false;
        const { head } = state.selection.main;
        const line = state.doc.lineAt(head);
        if (FoliumPaste.OPEN.test(line.text.slice(0, head - line.from))) return false;
        // Between brackets, so that a sign in the address cannot end the link.
        const inside = /[()]/.test(address) ? `<${address}>` : address;
        view.dispatch(state.replaceSelection(`[${name}](${inside})`), {
            userEvent: "input.paste",
            scrollIntoView: true,
        });
        return true;
    }

    // The name of the file as the lists show it, or null for an address of no file.
    static #name(address: string): string | null {
        const last = FoliumPaste.FILE.exec(address)?.[1];
        if (!last) return null;
        try {
            const name = decodeURIComponent(last).replace(/(.)\.(md|html?)$/i, "$1");
            return name.replace(/[\\[\]`*<|]/g, "\\$&");
        } catch {
            return null;
        }
    }
}
