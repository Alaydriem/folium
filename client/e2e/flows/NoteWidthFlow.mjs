export class NoteWidthFlow {
    name = "note width";

    async choose(s, choice) {
        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        const group = s.page.getByRole("radiogroup", { name: "Note width" });
        await group.getByText(choice, { exact: true }).click();
    }

    // The note, and the room between the insets of its page, beside the panel when it is open.
    measure(s) {
        return s.page.evaluate(() => {
            const columns = [...document.querySelectorAll(".note-page .columns")].find((part) =>
                part.checkVisibility(),
            );
            const style = getComputedStyle(columns);
            const box = columns.getBoundingClientRect();
            const panel = columns.querySelector(".relations")?.getBoundingClientRect();
            const note = columns.querySelector(".note").getBoundingClientRect();
            return {
                panel: !!panel,
                left: box.left + parseFloat(style.paddingLeft),
                right: panel
                    ? panel.left - parseFloat(style.columnGap)
                    : box.right - parseFloat(style.paddingRight),
                noteLeft: note.left,
                noteRight: note.right,
                width: note.width,
            };
        });
    }

    async open(s) {
        await s.openNote("garden", "Welcome.md");
        const details = s.page
            .getByRole("button", { name: "Note details", exact: true })
            .locator("visible=true");
        if ((await details.getAttribute("aria-expanded")) !== "true") await details.click();
        await s.page.waitForTimeout(400);
        const found = await this.measure(s);
        s.check(found.panel, "the details panel is not beside the note");
        return found;
    }

    async run(s) {
        await s.size([1920, 1080]);
        await this.choose(s, "Fill the window");
        let found = await this.open(s);
        s.check(
            Math.abs(found.noteLeft - found.left) <= 1 &&
                Math.abs(found.noteRight - found.right) <= 1,
            `the full note does not reach its insets: ${JSON.stringify(found)}`,
        );
        await s.shot("width-fill");

        await this.choose(s, "Fixed");
        const slider = s.page.getByRole("slider", { name: "Width of a note" });
        await slider.fill("900");
        found = await this.open(s);
        const centered = (now) =>
            Math.abs(now.width - 900) <= 1 &&
            Math.abs(now.noteLeft - now.left - (now.right - now.noteRight)) <= 1;
        s.check(centered(found), `the note of 900 px is not centered: ${JSON.stringify(found)}`);
        await s.shot("width-fixed");

        await s.restart();
        await s.size([1920, 1080]);
        found = await this.open(s);
        s.check(centered(found), `after a restart: ${JSON.stringify(found)}`);
        await this.choose(s, "Fill the window");
        await s.size(null);
    }
}
