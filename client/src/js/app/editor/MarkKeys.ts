import { EditorSelection, findClusterBreak, Prec, type EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { ListMark } from "./ListMark";
import { MarkSpans } from "./MarkSpans";
import { ParsedState } from "./ParsedState";

/** Arrows, Backspace and Delete while the marks are hidden. */
export class MarkKeys {
    static readonly extension = Prec.highest(
        keymap.of([
            { key: "ArrowLeft", run: (view) => MarkKeys.move(view, -1) },
            { key: "ArrowRight", run: (view) => MarkKeys.move(view, 1) },
            { key: "Home", mac: "Cmd-ArrowLeft", run: (view) => ListMark.home(view) },
            {
                key: "Backspace",
                run: (view) => ListMark.erase(view) || MarkKeys.erase(view, -1),
            },
            { key: "Delete", run: (view) => MarkKeys.erase(view, 1) },
        ]),
    );

    /** One visible character left or right, for each cursor. */
    static move(view: EditorView, direction: -1 | 1): boolean {
        const { state } = view;
        if (state.selection.ranges.some((range) => !range.empty)) return false;
        if (!ParsedState.tree(state)) return false;
        const ranges = state.selection.ranges.map((range) => {
            const step = MarkKeys.#step(state, range.head, direction);
            if (step) return EditorSelection.cursor(direction < 0 ? step[0] : step[1]);
            const mark = MarkKeys.#hidden(state, range.head, direction);
            return mark ? EditorSelection.cursor(direction < 0 ? mark[0] : mark[1]) : range;
        });
        view.dispatch({
            selection: EditorSelection.create(ranges, state.selection.mainIndex),
            scrollIntoView: true,
            userEvent: "select",
        });
        return true;
    }

    /** Removes one visible character. At the start of a heading it removes the heading mark. */
    static erase(view: EditorView, direction: -1 | 1): boolean {
        const { state } = view;
        // A selection goes through the filter.
        if (state.selection.ranges.some((range) => !range.empty)) return false;
        // Where the marks are not known yet, the usual key does its work: a key is never dead.
        if (!ParsedState.tree(state)) return false;
        // Away from hidden marks the usual keys do more, such as removing a list mark.
        if (!state.selection.ranges.some((range) => MarkKeys.#nearMark(state, range.head))) {
            return false;
        }
        if (direction < 0 && state.selection.ranges.length === 1) {
            const at = state.selection.main.head;
            const heading = MarkSpans.around(state, at, at).find(
                (span) => span.name === "Heading" && at <= span.open && at >= span.from,
            );
            if (heading) {
                view.dispatch({
                    changes: { from: heading.from, to: heading.open },
                    userEvent: "delete.marks",
                });
                return true;
            }
        }
        const steps = state.selection.ranges
            .map((range) => MarkKeys.#step(state, range.head, direction))
            .filter((step): step is [number, number] => step !== null);
        if (steps.length === 0) return true;
        const changes = state.changes(steps.map(([from, to]) => ({ from, to })));
        view.dispatch({
            changes,
            selection: EditorSelection.create(
                steps.map(([from]) => EditorSelection.cursor(changes.mapPos(from))),
            ),
            userEvent: "delete",
            scrollIntoView: true,
        });
        // The character before the cursor decides the format, as in a word processor.
        const head = view.state.selection.main.head;
        const run = MarkSpans.around(view.state, head, head).find(
            (span) => span.name !== "Heading" && span.to === head,
        );
        if (direction < 0 && steps.length === 1 && run) {
            view.dispatch({ selection: { anchor: run.close } });
        }
        return true;
    }

    static #nearMark(state: EditorState, at: number): boolean {
        return MarkSpans.marks(MarkSpans.around(state, at, at)).some(
            ([from, to]) => at >= from - 1 && at <= to + 1,
        );
    }

    static #hidden(
        state: EditorState,
        at: number,
        direction: -1 | 1,
    ): [number, number] | undefined {
        return MarkSpans.marks(MarkSpans.around(state, at, at)).find(
            (mark) => mark[direction < 0 ? 1 : 0] === at,
        );
    }

    // The next visible character from `at`, over hidden marks.
    static #step(state: EditorState, at: number, direction: -1 | 1): [number, number] | null {
        let place = at;
        for (let mark = MarkKeys.#hidden(state, place, direction); mark;) {
            place = direction < 0 ? mark[0] : mark[1];
            mark = MarkKeys.#hidden(state, place, direction);
        }
        const line = state.doc.lineAt(place);
        if (direction < 0 && place === line.from) return place ? [place - 1, place] : null;
        if (direction > 0 && place === line.to) {
            return place < state.doc.length ? [place, place + 1] : null;
        }
        const next = line.from + findClusterBreak(line.text, place - line.from, direction > 0);
        return direction < 0 ? [next, place] : [place, next];
    }
}
