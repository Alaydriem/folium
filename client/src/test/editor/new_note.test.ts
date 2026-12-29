import { afterEach, describe, expect, it, vi } from "vitest";
import { InsertChoice } from "../../js/app/editor/InsertChoice";
import { NewNote } from "../../js/app/editor/NewNote";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";

const REPO = FakeApi.REPO_ID;

describe("the link to a note that was just made", () => {
    afterEach(() => OpenNote.closeAll());

    async function make(api: FakeApi, failed = vi.fn()): Promise<string> {
        const note = await OpenNote.with("See ", {}, api);
        note.select(4);
        const { view } = note.editor;
        const asked = { api, repoId: REPO, notePath: "Plants/Beds/Water.md", name: "Mint" };
        await NewNote.write(view, asked, InsertChoice.cursor(view.state), failed);
        return note.text();
    }

    it("opens that note, also when another at the top has its name", async () => {
        const api = new FakeApi();
        api.changeOnDisk(REPO, "Mint.md", "At the top.");
        expect(await make(api)).toBe("See [[Plants/Beds/Mint]]");
    });

    it("is not written, with a word, when no link can be made", async () => {
        const api = new FakeApi();
        vi.spyOn(api, "linkTo").mockRejectedValue("no");
        const failed = vi.fn();
        expect(await make(api, failed)).toBe("See ");
        expect(failed).toHaveBeenCalledExactlyOnceWith(
            "The note was made, but no link was written.",
        );
    });
});
