export class ScreensFlow {
    name = "each screen at four sizes";

    static SIZES = [
        [1440, 900],
        [1180, 820],
        [820, 1180],
        [390, 844],
    ];

    async all(s, screen, wide) {
        for (const [width, height] of ScreensFlow.SIZES) {
            await s.size([width, height]);
            await s.page.waitForTimeout(350);
            await s.shot(`screen-${screen}-${width}x${height}`);
            // The page, or a frame that shows, is wider than the window.
            const over = await s.page.evaluate(() => {
                const edges = [...document.querySelectorAll("iframe")]
                    .filter((frame) => frame.checkVisibility())
                    .map((frame) => Math.round(frame.getBoundingClientRect().right));
                const right = Math.max(document.documentElement.scrollWidth, ...edges);
                return right - window.innerWidth;
            });
            if (over > 0) wide.push(`${screen} at ${width}: ${over} px too wide`);
        }
        await s.size(null);
        await s.page.waitForTimeout(400);
    }

    async run(s) {
        const wide = [];
        await s.openNote("garden", "Welcome.md");
        await this.all(s, "note", wide);
        await s.view("Artifacts");
        await s.page.locator(".screen:not([hidden]) button.card img").first().waitFor();
        await this.all(s, "library", wide);
        await (await s.row("Artifacts/Home/Shopping list.html")).click();
        await s.page.locator(".screen:not([hidden]) iframe").waitFor();
        await s.page.waitForTimeout(400);
        await this.all(s, "artifact", wide);
        await s.view("Graph");
        await s.page.locator(".screen:not([hidden]) canvas").waitFor();
        await s.page.waitForTimeout(1000);
        await this.all(s, "graph", wide);
        await s.page.getByRole("button", { name: "Repos and settings" }).click();
        await this.all(s, "repos", wide);
        if (s.repos.desk) {
            await s.useRepo("desk");
            await s.sidebar().getByRole("status").getByRole("button").click();
            await this.all(s, "sync", wide);
            await s.page
                .getByRole("button", { name: "Sync history" })
                .locator("visible=true")
                .click();
            await this.all(s, "history", wide);
        }
        await s.page.keyboard.press("Control+Shift+F");
        await s.page.getByPlaceholder("Search notes and artifacts").fill("seed");
        await this.all(s, "search", wide);
        s.check(wide.length === 0, wide.join("; "));
    }
}
