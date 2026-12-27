import fs from "node:fs";
import { NoteFiles } from "../lib/NoteFiles.mjs";

export class CoverFlow {
    name = "cover of a note";

    static NOTE = "Notes/Cover me.md";

    async picture(s) {
        const bytes = await s.page.evaluate(async () => {
            const canvas = document.createElement("canvas");
            canvas.width = 320;
            canvas.height = 120;
            const context = canvas.getContext("2d");
            context.fillStyle = "#4a8";
            context.fillRect(0, 0, 320, 120);
            const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
            return [...new Uint8Array(await blob.arrayBuffer())];
        });
        return Buffer.from(bytes);
    }

    covers(s) {
        return s.page.locator(".screen:not([hidden]) .note-page.with-cover .cover .picture");
    }

    // The width of the picture behind the note, or null while there is none.
    drawn(s) {
        return s.until("the cover picture", async () => {
            if ((await this.covers(s).count()) === 0) return null;
            return this.covers(s).evaluate(async (element) => {
                const url = /url\("(.*)"\)/.exec(element.style.backgroundImage)?.[1];
                const image = new Image();
                image.src = url;
                await image.decode();
                return image.naturalWidth === 320;
            });
        });
    }

    async run(s) {
        const from = "Pictures/cover-leaf.png";
        const to = "Pictures/cover-moved.png";
        s.write("garden", CoverFlow.NOTE, "A note with a picture over it.\n");
        s.write("garden", from, await this.picture(s));
        await s.page.waitForTimeout(1000);
        const root = s.repos.garden.root;
        const before = NoteFiles.read(root);
        await s.useRepo("garden");
        await s.menu(await s.row(CoverFlow.NOTE), "Choose a cover");
        await s.page
            .getByRole("dialog", { name: "Choose a cover" })
            .getByRole("button", { name: "cover-leaf.png", exact: true })
            .click();
        await this.drawn(s);

        await s.restart();
        await s.reset();
        await s.openNote("garden", CoverFlow.NOTE);
        await this.drawn(s);

        await (await s.row(from)).focus();
        await s.page.keyboard.press("F2");
        await s.dialog().locator("input").fill("cover-moved");
        await s.answer("Rename file");
        await s.until("the renamed picture", () => fs.existsSync(s.file("garden", to)));
        await s.reset();
        await s.openNote("garden", CoverFlow.NOTE);
        await this.drawn(s);
        await s.shot("cover");

        s.app.errors.length = 0;
        fs.rmSync(s.file("garden", to));
        await s.until("no cover", async () => (await this.covers(s).count()) === 0);
        await s.page.waitForTimeout(1500);
        await s.titled("Cover me");
        const alerts = await s.page.locator('[role="alert"]:visible').allInnerTexts();
        s.check(alerts.length === 0, `an error shows: ${alerts.join("; ")}`);
        s.check(s.app.errors.length === 0, `page errors: ${s.app.errors.join("; ")}`);
        await s.shot("cover-gone");
        const changed = NoteFiles.changed(before, NoteFiles.read(root));
        s.check(changed.length === 0, `note files changed: ${changed}`);
    }
}
