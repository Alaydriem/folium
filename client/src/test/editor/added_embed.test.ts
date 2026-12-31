import { waitFor } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import { EmbedLine } from "../../js/app/editor/EmbedLine";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";

describe("the link of an added picture", () => {
    it("shows a picture with an encoded address", () => {
        const line = "![Photo (1)](.attachments/Note.md/Photo%20%281%29.png)";

        expect(EmbedLine.parse(line)).toMatchObject({
            kind: "image",
            target: "[Photo (1)](.attachments/Note.md/Photo%20%281%29.png)",
        });
    });

    const captions = async (text: string) => {
        const api = new FakeApi();
        // The picture is there, at whatever address the link has for it.
        api.resolveLink = async () => ({
            path: "image.png",
            heading: null,
            choices: [],
            places: [],
        });
        const note = await OpenNote.with(`one\n${text}\n`, {}, api);
        const content = note.editor.view.dom;
        await waitFor(() => expect(content.querySelector(".cm-embed")).not.toBeNull());
        return [...content.querySelectorAll(".cm-caption")].map((found) => found.textContent);
    };

    it("puts no caption under it", async () => {
        const links = [
            "![image](.attachments/Sample.md/image.png)",
            "![Photo (1)](.attachments/My%20note.md/Photo%20%281%29.png)",
            // The number that a rename gives the file beside another of its name.
            "![image](.attachments/Sample.md/image%202.png)",
        ];
        for (const link of links) {
            document.body.replaceChildren();

            expect(await captions(link), link).toEqual([]);
        }
    });

    it("puts no caption under it after a move or a copy of the note", async () => {
        const links = [
            "![image](Sub/.attachments/New.md/image.png)",
            "![image](../.attachments/Sample.md/image.png)",
        ];
        for (const link of links) {
            document.body.replaceChildren();

            expect(await captions(link), link).toEqual([]);
        }
    });

    it("keeps the caption of a link that a person wrote", async () => {
        expect(await captions("![The long bed](.attachments/Sample.md/image.png)")).toEqual([
            "The long bed",
        ]);
        document.body.replaceChildren();
        expect(await captions("![image](image.png)")).toEqual(["image"]);
    });
});
