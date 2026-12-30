import { afterEach, describe, expect, it, vi } from "vitest";
import { InsertChoice } from "../../js/app/editor/InsertChoice";
import { NewNote } from "../../js/app/editor/NewNote";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";

const REPO = FakeApi.REPO_ID;

describe("the link to a note that was just made", () => {
    afterEach(() => OpenNote.closeAll());

    async function make(api: FakeApi, failed = vi.fn(), name = "Mint"): Promise<string> {
        const note = await OpenNote.with("See ", {}, api);
        note.select(4);
        const { view } = note.editor;
        const asked = { api, repoId: REPO, notePath: "Plants/Beds/Water.md", name };
        await NewNote.write(view, asked, InsertChoice.cursor(view.state), failed);
        return note.text();
    }

    it("opens that note, also when another at the top has its name", async () => {
        const api = new FakeApi();
        api.changeOnDisk(REPO, "Mint.md", "At the top.");
        expect(await make(api)).toBe("See [[Plants/Beds/Mint]]");
    });

    it.each([
        "Mint?",
        "Mint: red",
        'The "good" mint',
        "Mint*",
        "<Mint",
        "Mint>",
        "Beds/Mint",
        "Beds\\Mint",
        ".mint",
    ])("is not made for the name %s, with words about names", async (name) => {
        const api = new FakeApi();
        const create = vi.spyOn(api, "createNote");
        const failed = vi.fn();
        expect(await make(api, failed, name)).toBe("See ");
        expect(create).not.toHaveBeenCalled();
        expect(failed).toHaveBeenCalledExactlyOnceWith(
            'The note was not made. A name cannot hold ? : " * < > / \\ or start with a dot.',
        );
    });

    it("is not made for a name that Windows keeps, and says so", async () => {
        const api = new FakeApi();
        const create = vi.spyOn(api, "createNote");
        const failed = vi.fn();
        expect(await make(api, failed, "Aux")).toBe("See ");
        expect(create).not.toHaveBeenCalled();
        expect(failed).toHaveBeenCalledExactlyOnceWith(
            "Windows keeps the name “Aux” for itself. Choose another one.",
        );
        await OpenNote.closeAll();

        expect(await make(api, failed, "Auxiliary beds")).toContain("Auxiliary beds]]");
    });

    it("says to try again when the note fails for another reason", async () => {
        const api = new FakeApi();
        vi.spyOn(api, "createNote").mockRejectedValue("the disk is full");
        const failed = vi.fn();
        expect(await make(api, failed)).toBe("See ");
        expect(failed).toHaveBeenCalledExactlyOnceWith("The note was not made. Try again.");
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
