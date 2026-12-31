export class SplitFlow {
    name = "two tabs side by side";

    static CLOCK = "Artifacts/Home/Clock.html";
    static MIXER = "Artifacts/Home/Colour mixer.html";

    side(s, name) {
        return s.page.locator(`[data-side="${name}"]`);
    }

    // The side in use, as the row of tabs says it too.
    async used(s, name) {
        await s.until(`the ${name} side in use`, async () => {
            const chosen = await s.tabs().and(s.page.locator('[aria-selected="true"]'));
            return (
                (await this.side(s, name).getAttribute("data-place")) ===
                (await chosen.getAttribute("id"))
            );
        });
    }

    async middle(box) {
        const { x, y, width, height } = await box.boundingBox();
        return [Math.round(x + width / 2), Math.round(y + height / 2)];
    }

    async press(s, name) {
        const [x, y] = await this.middle(this.side(s, name));
        await s.page.mouse.click(x, y);
    }

    async sides(s, count) {
        await s.until(`${count} sides`, async () => {
            const shown = s.page.locator(".screen:visible");
            return (await shown.count()) === count;
        });
    }

    async run(s) {
        await s.useRepo("garden");
        await s.openNote("garden", "Welcome.md");
        await s.menu(await s.row(SplitFlow.CLOCK), "Open beside");
        await this.sides(s, 2);
        await this.used(s, "right");
        await this.side(s, "right").locator("iframe").waitFor();
        await s.page.waitForTimeout(800);
        await s.shot("split");

        await this.typing(s);
        await this.pages(s);
        await this.line(s);
        await this.drag(s);
        await this.narrow(s);
        await this.small(s);
        await this.again(s);

        const tabs = await s.tabs().count();
        await s.menu(s.tabs().first(), "End split");
        await this.sides(s, 1);
        s.check((await s.tabs().count()) === tabs, "a tab went away with the split");
    }

    // What is typed goes to the side that was pressed, and to no other one after a tab key.
    async typing(s) {
        const left = this.side(s, "left").locator(".cm-content");
        await left.click();
        await this.used(s, "left");
        await s.page.keyboard.press("Control+End");
        await s.page.keyboard.type(" Seen beside the clock.");
        await s.until("the words on the disk", () =>
            s.read("garden", "Welcome.md").includes("Seen beside the clock."),
        );
        await s.page.keyboard.press("Control+Tab");
        await this.used(s, "right");
        await s.page.keyboard.type("lost");
        await s.page.waitForTimeout(1200);
        s.check(!s.read("garden", "Welcome.md").includes("lost"), "text went to the other side");
    }

    // A press in a page chooses its side, also when the other side is a page too.
    async pages(s) {
        await this.press(s, "left");
        await this.used(s, "left");
        await (await s.row(SplitFlow.MIXER)).click();
        await this.side(s, "left").locator("iframe").waitFor();
        await s.page.waitForTimeout(800);
        await this.press(s, "right");
        await this.used(s, "right");
        await this.press(s, "left");
        await this.used(s, "left");
        await s.shot("split-pages");
        // A file that is opened goes to the side in use.
        await (await s.row("Welcome.md")).click();
        await this.side(s, "left").locator(".cm-content").waitFor();
        await this.used(s, "left");
    }

    async line(s) {
        const line = s.page.getByRole("separator", { name: "Width of the two sides" });
        const before = await this.side(s, "left").boundingBox();
        const [x, y] = await this.middle(line);
        await s.page.mouse.move(x, y);
        await s.page.mouse.down();
        await s.page.mouse.move(x - 120, y, { steps: 8 });
        await s.page.mouse.up();
        const after = await this.side(s, "left").boundingBox();
        const moved = Math.round(before.width - after.width);
        s.check(moved > 60, `the line moved ${moved} px`);
        await s.page.waitForTimeout(400);
        await s.shot("split-moved");
        s.note(`the line moved ${moved} px`);
    }

    // The tab of the right side, dragged to the left edge, goes to the left.
    async drag(s) {
        const right = await this.side(s, "right").getAttribute("data-place");
        const [x, y] = await this.middle(s.page.locator(`[role="tab"][id="${right}"]`));
        const page = await s.page.locator("main .content").boundingBox();
        const { mouse } = s.page;
        await mouse.move(x, y);
        await mouse.down();
        await mouse.move(x + 6, y + 6, { steps: 3 });
        await mouse.move(page.x + 60, page.y + page.height / 2, { steps: 10 });
        await mouse.move(page.x + 62, page.y + page.height / 2);
        await s.page.waitForTimeout(300);
        await s.shot("split-drop");
        await mouse.up();
        await s.until(
            "the dragged tab on the left",
            async () => (await this.side(s, "left").getAttribute("data-place")) === right,
        );
        await this.sides(s, 2);
    }

    // Each side as narrow as it may be, in a window that is wide.
    async small(s) {
        const line = s.page.getByRole("separator", { name: "Width of the two sides" });
        const [x, y] = await this.middle(line);
        await s.page.mouse.move(x, y);
        await s.page.mouse.down();
        await s.page.mouse.move(400, y, { steps: 10 });
        await s.page.mouse.up();
        await s.page.waitForTimeout(400);
        await this.whole(s, "left");
        await s.shot("split-small-page");

        await line.dblclick();
        await this.side(s, "right").locator(".cm-content").click();
        await this.used(s, "right");
        await s.menu(await s.row("Welcome.md"), "Show in graph");
        const close = this.side(s, "right").getByRole("button", { name: "Close the graph" });
        await close.waitFor();
        await s.page.waitForTimeout(1500);
        // The graph has more buttons, one for each note, which only a screen reader finds.
        await this.whole(s, "right", close);
        await s.shot("split-graph");
        await close.click();

        await s.view("Artifacts");
        await s.page.waitForTimeout(1200);
        await this.whole(s, "right");
        await s.shot("split-library");
        await (await s.row("Welcome.md")).click();
        await this.side(s, "right").locator(".cm-content").waitFor();
    }

    // No button of a side is cut by its edge.
    async whole(s, name, buttons = this.side(s, name).locator("button:visible")) {
        const { x, width } = await this.side(s, name).boundingBox();
        for (const button of await buttons.all()) {
            const box = await button.boundingBox();
            if (!box) continue;
            const inside = box.x >= x - 1 && box.x + box.width <= x + width + 1;
            const label = await button.getAttribute("aria-label");
            s.check(inside, `${label ?? (await button.innerText())} is cut in the ${name} side`);
        }
    }

    async narrow(s) {
        await s.size([700, 800]);
        await this.sides(s, 1);
        await s.page.waitForTimeout(400);
        await s.shot("split-narrow");
        await s.size(null);
        await this.sides(s, 2);
    }

    async again(s) {
        const places = async () => [
            await this.side(s, "left").getAttribute("data-place"),
            await this.side(s, "right").getAttribute("data-place"),
        ];
        const before = (await places()).join();
        await s.restart();
        await this.sides(s, 2);
        s.check((await places()).join() === before, "other sides after the restart");
        await s.page.waitForTimeout(800);
        await s.shot("split-restart");
    }
}
