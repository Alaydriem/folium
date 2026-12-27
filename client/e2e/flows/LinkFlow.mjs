import fs from "node:fs";

export class LinkFlow {
    name = "link and rename";

    async run(s) {
        await s.openNote("garden", "Notes/Compost.md");
        await s.editor().click();
        await s.page.keyboard.press("Control+End");
        await s.page.keyboard.press("Enter");
        await s.page.keyboard.type("Good with [[Basi");
        await s.page
            .getByRole("listbox", { name: "Link to a note" })
            .getByRole("option", { name: "Basil", exact: true })
            .waitFor();
        await s.page.waitForTimeout(300);
        await s.page.keyboard.press("Enter");
        await s.until("the picked link in the file", () =>
            /\[\[(Plants\/)?Basil\]\]/.test(s.read("garden", "Notes/Compost.md")),
        );

        const row = await s.row("Plants/Basil.md");
        await row.focus();
        await s.page.keyboard.press("F2");
        await s.dialog().locator("input").fill("Sweet basil");
        await s.answer("Rename note");
        await s.until("the renamed file", () => s.read("garden", "Plants/Sweet basil.md"));
        await s.until("the link with the new name", () =>
            /\[\[(Plants\/)?Sweet basil\]\]/.test(s.read("garden", "Notes/Compost.md")),
        );
        s.check(s.read("garden", "Plants/Basil.md") === null, "the old file is still there");
        await s.until("the new name in the open note", async () =>
            (await s.editor().innerText()).includes("Sweet basil"),
        );
        await s.shot("link-rename");
        await s.editor().getByText("Sweet basil").first().click();
        await s.until("the linked note after a click", () =>
            s.page.getByRole("heading", { level: 1, name: "Sweet basil" }).isVisible(),
        );
        await this.inTitle(s);
    }

    title(s) {
        return s.page.locator(".screen:not([hidden]) h1");
    }

    async type(s, name) {
        await this.title(s).click();
        await s.page.keyboard.press("Control+A");
        await s.page.keyboard.type(name);
    }

    async inTitle(s) {
        const names = () => fs.readdirSync(s.file("garden", "Plants"));
        const text = () => this.title(s).innerText();

        await this.title(s).hover();
        await s.shot("title-hover");
        await this.type(s, "Thai basil");
        await s.shot("title-typing");
        await s.page.keyboard.press("Enter");
        await s.until("the file with the name of the title", () =>
            names().includes("Thai basil.md"),
        );
        s.check(!names().includes("Sweet basil.md"), "the old file is still there");
        await s.until("the link after the rename in the title", () =>
            /\[\[(Plants\/)?Thai basil\]\]/.test(s.read("garden", "Notes/Compost.md")),
        );
        await s.until("the cursor in the text", () =>
            s.page.evaluate(() => !!document.activeElement?.closest(".cm-content")),
        );
        await s.page.keyboard.press("Control+End");
        await s.page.keyboard.type(" Smells of anise.");
        await s.until("the words after the rename", () =>
            s.read("garden", "Plants/Thai basil.md")?.includes("Smells of anise."),
        );

        await this.type(s, "thai basil");
        await s.page.keyboard.press("Enter");
        await s.until("the small letters in the folder", () => names().includes("thai basil.md"));
        await s.until("the title with small letters", async () => (await text()) === "thai basil");
        // The rename ends with the cursor in the text. Typing before that would lose the title.
        await s.until("the cursor in the text again", () =>
            s.page.evaluate(() => !!document.activeElement?.closest(".cm-content")),
        );

        const used = names().find((name) => name.endsWith(".md") && name !== "thai basil.md");
        for (const name of ["CON", used.replace(/\.md$/, "")]) {
            await this.type(s, name);
            await s.page.keyboard.press("Enter");
            await s.sleep(500);
            s.check(names().includes("thai basil.md"), `the file lost its name to "${name}"`);
            s.check((await text()) === name, `the title does not hold "${name}" any more`);
        }
        await (await s.row("Notes/Compost.md")).click();
        await s.titled("Compost");
        s.check(names().includes("thai basil.md"), "the file lost its name after the click");

        // The other note starts with its name, so it has no title of its own.
        await (await s.row("Plants/thai basil.md")).click();
        await s.titled("thai basil");
        await s.size([390, 844]);
        await s.reload();
        await s.page.locator("h1[contenteditable]").locator("visible=true").waitFor();
        await s.shot("title-phone");
        await s.size(null);
        await s.reload();
    }
}
