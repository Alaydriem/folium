import { EditorView } from "@codemirror/view";
import type { SearchHit } from "../../js/bindings";

/** Puts an open note at the match that was chosen in search. */
export class SearchJumps {
    private static readonly views = new Map<string, EditorView>();
    private static readonly wanted = new Map<string, SearchHit>();

    static ask(hit: SearchHit): void {
        const key = SearchJumps.key(hit.repo_id, hit.path);
        const view = SearchJumps.views.get(key);
        if (view) SearchJumps.show(view, hit);
        else SearchJumps.wanted.set(key, hit);
    }

    // Call when the editor of a note holds its text. The result detaches it.
    static attach(repoId: string, path: string, view: EditorView): () => void {
        const key = SearchJumps.key(repoId, path);
        SearchJumps.views.set(key, view);
        const hit = SearchJumps.wanted.get(key);
        SearchJumps.wanted.delete(key);
        if (hit) SearchJumps.show(view, hit);
        return () => {
            if (SearchJumps.views.get(key) === view) SearchJumps.views.delete(key);
        };
    }

    // The offset of the search counts the line ends and the byte order mark of the file, which
    // the editor does not. So the line of the match is found again, nearest to that offset.
    static position(text: string, hit: SearchHit): number | null {
        if (hit.at === null) return null;
        const inLine = hit.ranges[0]?.[0] ?? 0;
        let best: number | null = null;
        let from = hit.excerpt ? text.indexOf(hit.excerpt) : -1;
        while (from >= 0) {
            const at = from + inLine;
            if (best === null || Math.abs(at - hit.at) < Math.abs(best - hit.at)) best = at;
            from = text.indexOf(hit.excerpt, from + 1);
        }
        return best ?? Math.min(hit.at, text.length);
    }

    private static show(view: EditorView, hit: SearchHit): void {
        const at = SearchJumps.position(view.state.doc.toString(), hit);
        if (at === null) return;
        const range = hit.ranges[0];
        const length = range ? range[1] - range[0] : 0;
        view.dispatch({
            selection: { anchor: at, head: Math.min(at + length, view.state.doc.length) },
            effects: EditorView.scrollIntoView(at, { y: "center" }),
        });
        view.focus();
    }

    private static key(repoId: string, path: string): string {
        return `${repoId}\n${path}`;
    }
}
