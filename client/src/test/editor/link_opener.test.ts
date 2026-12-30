import { afterEach, describe, expect, it, vi } from "vitest";
import { LinkAt } from "../../js/app/editor/LinkAt";
import { Menu } from "../../js/app/overlay/Menu";
import type { Overlays } from "../../js/app/overlay/Overlays";
import { OpenNote } from "./open";

describe("a link to a note that is not there", () => {
    afterEach(() => OpenNote.closeAll());

    async function open(target: string) {
        const said = vi.fn();
        const overlays = {
            confirm: { ask: async () => true },
            toast: { show: said },
        } as unknown as Overlays;
        const openNote = vi.fn();
        const host = { openNote, openFile: () => {}, openWeb: () => {} };
        const note = await OpenNote.with(`See [[${target}]] today.`, { overlays, host });
        const follow = () => {
            const link = LinkAt.find(note.editor.view.state, 6)!;
            const entry = note.editor
                .menu!.linkEntries(note.editor.view, link)
                .filter(Menu.isItem)
                .find((item) => item.label === "Open")!;
            entry.pick!(entry);
        };
        return { note, said, openNote, follow };
    }

    it("says so when the note cannot be made", async () => {
        const { note, said, openNote, follow } = await open("Old plan");
        vi.spyOn(note.api, "createNote").mockRejectedValue("the disk is full");

        follow();

        await vi.waitFor(() =>
            expect(said).toHaveBeenCalledExactlyOnceWith("The note was not made. Try again."),
        );
        expect(openNote).not.toHaveBeenCalled();
    });

    it("gives the words about names for a name that no file can hold", async () => {
        const { note, said, follow } = await open("What now?");
        const create = vi.spyOn(note.api, "createNote");

        follow();

        await vi.waitFor(() =>
            expect(said).toHaveBeenCalledExactlyOnceWith(
                'The note was not made. A name cannot hold ? : " * < > / \\ or start with a dot.',
            ),
        );
        expect(create).not.toHaveBeenCalled();
    });
});
