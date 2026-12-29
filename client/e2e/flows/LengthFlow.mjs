export class LengthFlow {
    name = "length of a note";

    static NOTE = "Notes/Garden year.md";

    // About 200 lines, with headings on three levels and the name "Water" two times.
    static text() {
        const part = (heading, words) => [
            heading,
            "",
            ...Array.from({ length: 11 }, (_, at) => [`${words}, day ${at + 1}.`, ""]).flat(),
        ];
        return [
            ...part("# Sowing", "Seeds go into the trays"),
            ...part("## Tomatoes", "Red cherry and yellow pear"),
            ...part("### Water", "The trays stay damp"),
            ...part("# Summer", "The beds fill up"),
            ...part("## Beans", "Climbing beans reach the wire"),
            ...part("### Water", "A deep soak by the wall"),
            ...part("# Harvest", "Baskets come in"),
            ...part("## Seeds to keep", "Dry pods go in a jar"),
        ].join("\n");
    }

    scroller(s) {
        return s.page.locator(".note-page .scroll:visible");
    }

    // The place of the first dash that has the color of the part on the screen.
    here(s) {
        return s.page
            .locator(".length-marks:visible .dash")
            .evaluateAll((dashes) => dashes.findIndex((dash) => dash.matches(".here")));
    }

    async run(s) {
        s.write("garden", LengthFlow.NOTE, `${LengthFlow.text()}\n`);
        await s.page.waitForTimeout(800);
        await s.size([1440, 900]);
        await s.openNote("garden", LengthFlow.NOTE);
        const marks = s.page.getByRole("button", { name: "Headings of this note" });
        await marks.waitFor();
        await s.until("the marks of the top", async () => (await this.here(s)) === 0);

        await this.scroller(s).evaluate((part) => (part.scrollTop = part.scrollHeight / 2));
        await s.until("the marks follow the scroll", async () => (await this.here(s)) > 10);
        await s.shot("length-marks");

        await marks.hover();
        const list = s.page.getByRole("menu", { name: "Headings" });
        await list.waitFor();
        await s.shot("length-list");

        await list.getByRole("menuitem", { name: "Water" }).nth(1).click();
        const top = (await this.scroller(s).boundingBox()).y;
        const heading = s.editor().locator(".cm-line", { hasText: /Water$/ });
        const below = s.editor().getByText("A deep soak by the wall, day 1.");
        await s.until("the second Water at the top", async () => {
            const after = await below.boundingBox();
            const boxes = await Promise.all(
                (await heading.all()).map((line) => line.boundingBox()),
            );
            const atTop = boxes.some((box) => box.y >= top - 4 && box.y < top + 40);
            return atTop && after.y > top && after.y < top + 200;
        });
        await s.size(null);
    }
}
