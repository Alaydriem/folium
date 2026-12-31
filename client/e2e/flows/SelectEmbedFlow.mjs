// One made-up dot, as a picture for a note.
const DOT =
    "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAeElEQVR4nO3QQREAAAjDMOZf9DDBg0svgaTppM" +
    "sCBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAEC" +
    "BAgQIECAAAECBAgQIECAAAECBAgQIECAAAECrgY4OAF/uoPR4gAAAABJRU5ErkJggg==";

export class SelectEmbedFlow {
    name = "select and remove a picture or a page";

    static TEXT = "Top.\n![[dot.png]]\n![[Clock.html]]\n![[Clock.html]]\nEnd.";

    async holds(s, wanted) {
        let last = "";
        await s
            .until(`${JSON.stringify(wanted)} in the note`, () => {
                last = s.read("garden", "Notes/Embeds.md")?.replace(/\r\n/g, "\n");
                return last?.trimEnd() === wanted;
            })
            .catch((error) => {
                throw new Error(`${error.message}; the file holds ${JSON.stringify(last)}`);
            });
    }

    async run(s) {
        s.write("garden", ".attachments/dot.png", Buffer.from(DOT, "base64"));
        s.write("garden", "Notes/Embeds.md", `${SelectEmbedFlow.TEXT}\n`);
        await s.page.waitForTimeout(800);
        await s.openNote("garden", "Notes/Embeds.md");
        const note = s.page.locator(".screen:not([hidden]) div.note");
        const keys = s.page.keyboard;
        const chosen = note.locator(".cm-selected");
        const picture = note.locator(".cm-image");

        await picture.click();
        await s.until("the selected picture", async () => (await chosen.count()) === 1);
        await s.shot("select-picture");
        await keys.press("Delete");
        await this.holds(s, "Top.\n![[Clock.html]]\n![[Clock.html]]\nEnd.");
        await keys.press("Control+z");
        await this.holds(s, SelectEmbedFlow.TEXT);
        await keys.press("Escape");
        await s.until("nothing selected", async () => (await chosen.count()) === 0);

        // A drag moves the selected picture in the text, and one Undo brings it back.
        await picture.click();
        await s.until("the picture to drag", async () => (await chosen.count()) === 1);
        const from = await picture.locator("img").boundingBox();
        const top = await note.getByText("Top.").boundingBox();
        await s.page.mouse.move(from.x + 8, from.y + 8);
        await s.page.mouse.down();
        await s.page.mouse.move(from.x + 30, from.y + 20, { steps: 5 });
        await s.page.mouse.move(top.x + 4, top.y + 4, { steps: 10 });
        await s.until("the place", () => note.locator(".cm-move-target").isVisible());
        await s.shot("select-drag-place");
        await s.page.mouse.up();
        await this.holds(s, "![[dot.png]]\nTop.\n![[Clock.html]]\n![[Clock.html]]\nEnd.");
        await s.shot("select-dragged");
        await keys.press("Control+z");
        await this.holds(s, SelectEmbedFlow.TEXT);
        await keys.press("Escape");

        const cards = note.locator(".cm-page:visible");
        await s.until("two pages", async () => (await cards.count()) === 2);
        // The card itself: under it there is a strip that nobody sees.
        const shown = (at) => cards.nth(at).locator(".card").boundingBox();
        const boxes = [await shown(0), await shown(1)];
        s.check(
            boxes[1].y >= boxes[0].y + boxes[0].height - 1,
            "the two pages lie over each other",
        );
        // A page goes by the handle in its head. The pages move down by one row when the text of the
        // picture shows, so the handle is taken only when it stands still.
        const handle = cards.nth(1).getByRole("button", { name: "Move", exact: true });
        let grip = await handle.boundingBox();
        await s.until("a still handle", async () => {
            await s.page.waitForTimeout(300);
            const last = grip;
            grip = await handle.boundingBox();
            return grip !== null && grip.y === last?.y;
        });
        const above = await note.getByText("Top.").boundingBox();
        await s.page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
        await s.page.mouse.down();
        await s.page.mouse.move(above.x + 40, above.y + above.height - 3, { steps: 10 });
        await s.shot("select-page-place");
        await s.page.mouse.up();
        await this.holds(s, "Top.\n![[Clock.html]]\n![[dot.png]]\n![[Clock.html]]\nEnd.");
        await keys.press("Control+z");
        await this.holds(s, SelectEmbedFlow.TEXT);
        await s.until("two pages again", async () => (await cards.count()) === 2);

        await cards.nth(1).locator(".cover").click();
        await s.until("one selected page", async () => (await chosen.count()) === 1);
        await s.shot("select-page");
        await cards.nth(1).getByRole("button", { name: "Remove from note" }).click();
        await this.holds(s, "Top.\n![[dot.png]]\n![[Clock.html]]\nEnd.");
        await keys.press("Control+z");
        await this.holds(s, SelectEmbedFlow.TEXT);

        await picture.click({ button: "right" });
        await s.page.getByRole("menuitem", { name: "Remove from note" }).click();
        await this.holds(s, "Top.\n![[Clock.html]]\n![[Clock.html]]\nEnd.");
        await keys.press("Control+z");
        await this.holds(s, SelectEmbedFlow.TEXT);

        // The arrows stop at the picture and at each page, one time each.
        await note.getByText("Top.").click();
        const ringed = () =>
            s.page.evaluate(() => {
                const screen = document.querySelector(".screen:not([hidden]) div.note");
                const all = [
                    ...screen.querySelectorAll(".cm-image"),
                    ...screen.querySelectorAll(".cm-page"),
                ];
                return all.flatMap((one, at) => (one.matches(".cm-selected") ? [at] : [])).join();
            });
        const step = async (key, wanted) => {
            await keys.press(key);
            await s.until(`ring "${wanted}" after ${key}`, async () => (await ringed()) === wanted);
        };
        for (const wanted of ["0", "1", "2", ""]) await step("ArrowDown", wanted);
        for (const wanted of ["2", "1", "0", ""]) await step("ArrowUp", wanted);
        for (const wanted of ["0", "1", "2", ""]) await step("ArrowDown", wanted);
        await keys.press("Home");
        await keys.type("Z");
        await this.holds(s, SelectEmbedFlow.TEXT.replace("End.", "ZEnd."));

        // A long line above a picture is left only from its last row.
        s.write("garden", "Notes/Rows.md", `${"Rake the long beds. ".repeat(12)}\n![[dot.png]]\n`);
        await s.page.waitForTimeout(800);
        await s.openNote("garden", "Notes/Rows.md");
        const line = note.locator(".cm-line").first();
        const { height } = await line.boundingBox();
        await line.click({ position: { x: 4, y: 6 } });
        await keys.press("Home");
        await keys.press("ArrowDown");
        s.check(height > 50, `the line has one row only: ${height} px`);
        s.check((await ringed()) === "", "the first press left a line of more than one row");
        for (let row = 0; row < 8 && (await ringed()) === ""; row++) await keys.press("ArrowDown");
        s.check((await ringed()) === "0", "the arrows did not reach the picture");
    }
}
