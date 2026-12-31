import fs from "node:fs";

export class TreePicksFlow {
    name = "select several in the file list";

    // A finger, which picks where a mouse opens.
    async tap(s, row) {
        const box = await row.boundingBox();
        const cdp = await s.page.context().newCDPSession(s.page);
        const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await s.page.waitForTimeout(200);
        await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
        await cdp.detach();
    }

    async run(s) {
        await s.useRepo("shed");
        const bar = () => s.page.getByRole("toolbar", { name: "Selected files" });
        const said = (count) => bar().getByText(`${count} selected`, { exact: true }).waitFor();
        await (await s.row("Welcome.md")).click();
        await (await s.row("Seasons")).click({ modifiers: ["Shift"] });
        // "Tools" is between them.
        await said(3);
        await (await s.row("Plants")).click({ modifiers: ["Control"] });
        await said(4);
        const words = bar().getByText("4 selected", { exact: true });
        const cut = await words.evaluate((el) => {
            const over = el.closest(".counts");
            return el.scrollWidth > el.clientWidth || over.scrollWidth > over.clientWidth;
        });
        s.check(!cut, "the count of the bar is cut");
        await s.shot("tree-picks");
        await s.page.keyboard.press("Escape");
        await bar().waitFor({ state: "detached" });

        await (await s.row("Welcome.md")).click({ modifiers: ["Control"] });
        await (await s.row("Seasons")).click({ modifiers: ["Control"] });
        await said(2);
        await s.page.keyboard.press("Delete");
        await s.dialog().getByText("Delete 2 items", { exact: false }).first().waitFor();
        await s.shot("tree-picks-question");
        await s.answer("Delete 2 items");
        const gone = ["Welcome.md", "Seasons"].map((one) => s.file("shed", one));
        await s.until("both off the disk", async () => gone.every((one) => !fs.existsSync(one)));
        await s.page.getByRole("button", { name: "Undo" }).click();
        await s.until("both back", async () => gone.every((one) => fs.existsSync(one)));

        await s.size([390, 844]);
        await s.page.waitForTimeout(400);
        const home = s.page.locator("section.files:visible");
        for (let tries = 0; tries < 8 && (await home.count()) === 0; tries++) {
            const back = s.page.getByRole("button", { name: "Back" }).locator("visible=true");
            const files = s.page
                .getByRole("navigation", { name: "Folium" })
                .getByRole("button", { name: "Files" });
            if (await back.count()) await back.first().click();
            else await files.click();
            await s.page.waitForTimeout(300);
        }
        const row = (path) => home.locator(`[role=tree] [data-path="${path}"]`);
        await s.menu(row("Welcome.md"), "Select");
        await said(1);
        await this.tap(s, row("Plants"));
        await said(2);
        await s.shot("tree-picks-phone");
        await bar().getByRole("button", { name: "Move" }).click();
        await s.page.getByText("Move 2 items").waitFor();
        await s.page.keyboard.press("Escape");
        await bar().getByRole("button", { name: "Close" }).click();
        await bar().waitFor({ state: "detached" });
    }
}
