// Each drag that starts a split, with a mouse.
export class SplitDragFlow {
    name = "a split by a drag";

    static CLOCK = "Artifacts/Home/Clock.html";

    async run(s) {
        await s.openNote("garden", "Welcome.md");
        await s.until("one tab", async () => (await s.tabs().count()) === 1);
        await this.pull(s, s.tabs().first(), "right", "split-drag-tab");
        await this.stands(s, "right", "Welcome");
        await this.sides(s, 2);
        // The empty side is in use, so the next file goes there.
        await (await s.row(SplitDragFlow.CLOCK)).click();
        await this.stands(s, "left", "Clock");
        await this.end(s);

        // The tab in use, with a neighbor.
        await this.pull(s, this.chosen(s), "left");
        await this.sides(s, 2);
        await this.end(s);

        await s.openNote("garden", "Welcome.md");
        const before = s.read("garden", "Welcome.md");
        const row = await s.row(SplitDragFlow.CLOCK);
        await this.pull(s, row, "right", "split-drag-file");
        await this.sides(s, 2);
        await this.stands(s, "right", "Clock");
        await this.stands(s, "left", "Welcome");
        await s.page.waitForTimeout(1200);
        s.check(s.read("garden", "Welcome.md") === before, "the drop changed the note");
        await this.end(s);
    }

    chosen(s) {
        return s.tabs().and(s.page.locator('[aria-selected="true"]'));
    }

    async sides(s, count) {
        // An empty side has no screen, so the line between the sides is counted.
        const line = s.page.getByRole("separator", { name: "Width of the two sides" });
        await s.until(`${count} sides`, async () => (await line.count()) === count - 1);
    }

    async stands(s, side, name) {
        await s.until(`${name} on the ${side}`, async () => {
            const id = await s.page.locator(`[data-side="${side}"]`).getAttribute("data-place");
            const tab = s.page.locator(`[role="tab"][id="${id}"]`);
            return (await tab.count()) === 1 && (await tab.textContent()).includes(name);
        });
    }

    async end(s) {
        await s.menu(this.chosen(s), "End split");
        await this.sides(s, 1);
    }

    async pull(s, box, side, picture) {
        const { x, y, width, height } = await box.boundingBox();
        const page = await s.page.locator("main .content").first().boundingBox();
        const to = side === "left" ? page.x + 40 : page.x + page.width - 40;
        const down = page.y + page.height / 2;
        const { mouse } = s.page;
        await mouse.move(x + width / 2, y + height / 2);
        await mouse.down();
        await mouse.move(x + width / 2 + 6, y + height / 2 + 6, { steps: 3 });
        await mouse.move(to, down, { steps: 12 });
        await mouse.move(to + 2, down);
        await s.page.getByText(`Open on the ${side}`, { exact: true }).waitFor();
        if (picture) await s.shot(picture);
        await mouse.up();
        await s.page.waitForTimeout(400);
    }
}
