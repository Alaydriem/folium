import fs from "node:fs";

export class PasteFlow {
    name = "paste an image";

    async run(s) {
        await s.openNote("garden", "Notes/Ideas.md");
        await s.editor().click();
        await s.page.keyboard.press("Control+End");
        await s.page.keyboard.press("Enter");
        const bytes = await s.editor().evaluate(async (element) => {
            const canvas = document.createElement("canvas");
            canvas.width = 160;
            canvas.height = 90;
            const context = canvas.getContext("2d");
            context.fillStyle = "#4a8";
            context.fillRect(0, 0, 160, 90);
            const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
            const data = new DataTransfer();
            data.items.add(new File([blob], "pasted-leaf.png", { type: "image/png" }));
            element.dispatchEvent(
                new ClipboardEvent("paste", {
                    clipboardData: data,
                    bubbles: true,
                    cancelable: true,
                }),
            );
            return [...new Uint8Array(await blob.arrayBuffer())];
        });
        const link = await s.until("the image link in the file", () =>
            /!\[pasted-leaf\]\((\.attachments\/Ideas\.md\/[^)]*)\)/.exec(
                s.read("garden", "Notes/Ideas.md"),
            ),
        );
        const root = s.repos.garden.root;
        const saved = fs
            .readdirSync(root, { recursive: true })
            .find((name) => name.endsWith("pasted-leaf.png"));
        s.check(saved?.includes(".attachments"), `the file of the link ${link[1]}: ${saved}`);
        s.check(
            Buffer.from(bytes).equals(fs.readFileSync(s.file("garden", saved))),
            "the saved image differs from the pasted one",
        );
        await s.page.keyboard.press("Control+Home");
        await s.until("the picture drawn in the note", () =>
            s.page.evaluate(() =>
                [...document.querySelectorAll(".cm-content img")].some(
                    (image) => image.naturalWidth === 160,
                ),
            ),
        );
        await s.shot("paste-image");
    }
}
