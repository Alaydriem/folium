// The split at the sizes of an iPad, with a finger for every step that starts or arranges it.
export class SplitTouchFlow {
    name = "two tabs side by side on a tablet";

    static CLOCK = "Artifacts/Home/Clock.html";

    async run(s) {
        await s.size([1180, 820]);
        await s.openNote("garden", "Welcome.md");
        await (await s.row(SplitTouchFlow.CLOCK)).click({ button: "middle" });
        await s.until("the clock in a tab", async () => (await this.tab(s, "Clock").count()) === 1);
        const finger = await s.page.context().newCDPSession(s.page);
        await finger.send("Emulation.setTouchEmulationEnabled", { enabled: true });

        await this.hold(s, finger, this.tab(s, "Welcome"));
        await this.tap(s, finger, s.page.getByRole("menuitem", { name: "Open beside" }));
        await this.sides(s, 2);
        await s.page.waitForTimeout(800);
        await this.presses(s, finger);
        await s.shot("tablet-wide");
        await this.line(s, finger);
        await this.drag(s, finger);
        await this.upright(s);

        const tabs = await s.tabs().count();
        await this.hold(s, finger, this.tab(s, "Welcome"));
        await this.tap(s, finger, s.page.getByRole("menuitem", { name: "End split" }));
        await this.sides(s, 1);
        s.check((await s.tabs().count()) === tabs, "a tab went away with the split");
        await this.file(s, finger);
        await finger.send("Emulation.setTouchEmulationEnabled", { enabled: false });
        await finger.detach();
        await s.size(null);
    }

    tab(s, name) {
        return s.tabs().filter({ hasText: name });
    }

    side(s, name) {
        return s.page.locator(`[data-side="${name}"]`);
    }

    // The side that shows this tab.
    async sideOf(s, name) {
        const id = await this.tab(s, name).getAttribute("id");
        return s.page.locator(`[data-place="${id}"]`);
    }

    async sides(s, count) {
        const shown = s.page.locator(".screen:visible");
        await s.until(`${count} sides`, async () => (await shown.count()) === count);
    }

    async middle(box) {
        const { x, y, width, height } = await box.boundingBox();
        return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
    }

    async touch(finger, type, at) {
        await finger.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
    }

    async tap(s, finger, box) {
        await box.waitFor();
        await this.touch(finger, "touchStart", await this.middle(box));
        await this.touch(finger, "touchEnd");
        await s.page.waitForTimeout(200);
    }

    async hold(s, finger, box) {
        await this.touch(finger, "touchStart", await this.middle(box));
        await s.page.waitForTimeout(700);
        await this.touch(finger, "touchEnd");
        await s.page.waitForTimeout(300);
    }

    async move(s, finger, from, to) {
        for (let step = 1; step <= 10; step++) {
            await this.touch(finger, "touchMove", {
                x: Math.round(from.x + ((to.x - from.x) * step) / 10),
                y: Math.round(from.y + ((to.y - from.y) * step) / 10),
            });
            await s.page.waitForTimeout(20);
        }
    }

    // The note, then the page, which hears the finger only in its own frame.
    async presses(s, finger) {
        for (const name of ["Welcome", "Clock", "Welcome", "Clock"]) {
            const side = await this.sideOf(s, name);
            // Not the middle of the note: a link can be there, and where depends on the date.
            const heading = side.getByText("Garden journal", { exact: true });
            await this.tap(s, finger, name === "Welcome" ? heading : side);
            await s.until(
                `${name} in use`,
                async () => (await this.tab(s, name).getAttribute("aria-selected")) === "true",
            );
        }
    }

    async line(s, finger) {
        const line = s.page.getByRole("separator", { name: "Width of the two sides" });
        const before = await this.side(s, "left").boundingBox();
        const from = await this.middle(line);
        await this.touch(finger, "touchStart", from);
        await this.move(s, finger, from, { x: from.x - 60, y: from.y });
        await this.touch(finger, "touchEnd");
        const after = await this.side(s, "left").boundingBox();
        const moved = Math.round(before.width - after.width);
        s.check(moved > 30, `the line moved ${moved} px`);
        s.note(`the line moved ${moved} px`);
    }

    // The tab of the right side, held and then moved to the left edge.
    async drag(s, finger) {
        const right = await this.side(s, "right").getAttribute("data-place");
        const from = await this.middle(s.page.locator(`[role="tab"][id="${right}"]`));
        const page = await s.page.locator("main .content").boundingBox();
        const to = { x: Math.round(page.x + 60), y: Math.round(page.y + page.height / 2) };
        await this.touch(finger, "touchStart", from);
        await s.page.waitForTimeout(700);
        await this.move(s, finger, from, to);
        await s.page.waitForTimeout(300);
        await s.shot("tablet-drag");
        await this.touch(finger, "touchEnd");
        await s.until(
            "the dragged tab on the left",
            async () => (await this.side(s, "left").getAttribute("data-place")) === right,
        );
        await this.sides(s, 2);
    }

    // A file of the list, which lies over the left of an upright page and goes after the drop.
    async file(s, finger) {
        await this.tap(s, finger, s.page.getByRole("button", { name: "Sidebar", exact: true }));
        const row = await s.row("Artifacts/Home/Shopping list.html");
        await s.page.waitForTimeout(400);
        const from = await this.middle(row);
        const page = await s.page.locator("main .content").first().boundingBox();
        const to = {
            x: Math.round(page.x + page.width - 40),
            y: Math.round(page.y + page.height / 2),
        };
        await this.touch(finger, "touchStart", from);
        await s.page.waitForTimeout(700);
        await this.move(s, finger, from, to);
        await s.page.waitForTimeout(300);
        await s.shot("tablet-file");
        await this.touch(finger, "touchEnd");
        await this.sides(s, 2);
        const right = await this.side(s, "right").getAttribute("data-place");
        const tab = s.page.locator(`[role="tab"][id="${right}"]`);
        s.check((await tab.textContent()).includes("Shopping list"), "not the dropped file");
        await s.until("the list closed", async () => !(await row.isVisible()));
        await s.shot("tablet-file-after");
    }

    async upright(s) {
        await s.size([820, 1180]);
        await s.page.waitForTimeout(600);
        await this.sides(s, 2);
        await s.shot("tablet-upright");
    }
}
