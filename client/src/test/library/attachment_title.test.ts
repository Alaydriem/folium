import { describe, expect, it } from "vitest";
import { LibraryFolders } from "../../components/library/LibraryFolders";

describe("the name of an attachment in the library", () => {
    it("says which note it belongs to", () => {
        expect(LibraryFolders.title("Books/.attachments/Note.md/leaf.png")).toBe("leaf · Note");
    });

    it("stays the file name for an attachment of no note", () => {
        expect(LibraryFolders.title("Books/.attachments/leaf.png")).toBe("leaf");
    });
});
