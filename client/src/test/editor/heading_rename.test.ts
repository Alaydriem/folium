import { Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HeadingRename } from "../../js/app/editor/HeadingRename";

describe("a first heading that was the name of the file", () => {
    const ask = vi.fn<(name: string) => void>();
    let view: EditorView;

    const open = (doc = "# Rows\nPeas") => {
        const watch = new HeadingRename(() => "Rows", ask);
        view = new EditorView({ doc, extensions: watch.extension(), parent: document.body });
    };
    const heading = (insert: string) =>
        view.dispatch({
            changes: { from: 0, to: view.state.doc.line(1).to, insert },
            selection: { anchor: insert.length },
        });
    const leave = () => view.dispatch({ selection: { anchor: view.state.doc.length } });

    afterEach(() => {
        view.destroy();
        ask.mockReset();
    });

    it("is offered as the new name when the cursor leaves the line, once", () => {
        open();
        heading("# Rose");
        heading("# **Rose** beds");
        expect(ask).not.toHaveBeenCalled();
        leave();
        expect(ask).toHaveBeenCalledExactlyOnceWith("Rose beds");
        heading("# Rose beds #");
        leave();
        expect(ask).toHaveBeenCalledOnce();
        heading("# Dahlias");
        leave();
        expect(ask).toHaveBeenLastCalledWith("Dahlias");
        heading("# Rose beds");
        leave();
        expect(ask).toHaveBeenCalledTimes(2);
    });

    it("is not offered when it is the old name again", () => {
        open();
        heading("# Rose");
        heading("# rows");
        leave();
        expect(ask).not.toHaveBeenCalled();
    });

    it.each(["# ", "Rose", "## Rose", "# a/b", "# .x", "# Rose: beds", "# Why?"])(
        "is not offered as %j, which is no name for a file",
        (line) => {
            open();
            heading(line);
            leave();
            expect(ask).not.toHaveBeenCalled();
        },
    );

    it("is not offered when the change came from the disk", () => {
        open();
        view.dispatch({
            changes: { from: 2, to: 6, insert: "Rose" },
            annotations: Transaction.addToHistory.of(false),
        });
        leave();
        expect(ask).not.toHaveBeenCalled();
    });

    it("is not offered in a note with other words as its heading", () => {
        open("# Garden\nPeas");
        heading("# Rose");
        leave();
        expect(ask).not.toHaveBeenCalled();
    });
});
