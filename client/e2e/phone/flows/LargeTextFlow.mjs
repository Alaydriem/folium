// The parts at the edges of the screen, with the text of Android at its usual size and at 1.5.
export class LargeTextFlow {
    name = "large text";

    static SCALES = ["1.0", "1.5"];
    // The bars that hold words beside each other. The room between them scrolls.
    static BARS = [".phone-top", "nav.dock", "[data-bar=selection]", ".library .head"];
    static PAGES = ["Bed plan", "Seed list", "Water plan"];

    async run(w) {
        for (const name of LargeTextFlow.PAGES) {
            w.server.write(`${name}.html`, `<h1>${name}</h1><p>Made up.</p>`);
        }
        w.server.write("Watering the young trees.md", "# Watering the young trees\n\nMade up.\n");
        await (await w.phone.page()).invoke("sync_now", { repo_id: w.repo.id });
        const before = w.phone.shell("settings", "get", "system", "font_scale").trim();
        const faults = [];
        try {
            for (const scale of LargeTextFlow.SCALES) {
                w.phone.shell("settings", "put", "system", "font_scale", scale);
                w.phone.leavePage();
                w.phone.shell("am", "force-stop", w.phone.package);
                w.phone.open();
                await w.sleep(4000);
                await this.views(w, scale, faults);
            }
        } finally {
            w.phone.leavePage();
            const usual = before === "null" ? "1.0" : before;
            w.phone.shell("settings", "put", "system", "font_scale", usual);
        }
        w.sound();
        w.check(!faults.length, faults.join("; "));
    }

    async views(w, scale, faults) {
        const page = await w.phone.page();
        const look = async (name) => {
            await w.sleep(1000);
            w.picture(`text-${scale}-${name}`);
            for (const fault of await this.faults(page)) {
                w.say(`${scale} ${name}: ${fault}`);
                faults.push(`${scale} ${name}: ${fault}`);
            }
        };
        // Folium opens again with what was open.
        if (!(await page.evaluate(() => !!document.querySelector("nav.dock")?.checkVisibility()))) {
            w.phone.back();
        }
        await page.press("Files");
        await look("files");
        await w.file("Watering the young trees");
        await page.until("the note", () => page.editing());
        await look("note");
        w.phone.back();
        await page.press("Artifacts");
        await page.until("the pages", async () => (await page.text()).includes("Water plan"));
        await look("artifacts");
        await page.press("Select");
        for (const name of LargeTextFlow.PAGES.slice(0, 2)) {
            await page.evaluate((wanted) => {
                [...document.querySelectorAll(".artifact-card")]
                    .find((one) => one.textContent.includes(wanted))
                    .click();
            }, name);
        }
        await page.until("two picked", async () => (await page.text()).includes("2 selected"));
        await look("picked");
        w.phone.back();
        await page.until("no bar", async () => !(await page.text()).includes("selected"));
    }

    // Words that lie over other words of their bar, and words that leave the screen.
    faults(page) {
        return page.evaluate((bars) => {
            // What shows of the words, after the parts around them have cut them.
            const box = (node) => {
                const range = document.createRange();
                range.selectNodeContents(node);
                const cut = { ...JSON.parse(JSON.stringify(range.getBoundingClientRect())) };
                for (let at = node.parentElement; at; at = at.parentElement) {
                    if (getComputedStyle(at).overflowX === "visible") continue;
                    const { left, right, top, bottom } = at.getBoundingClientRect();
                    cut.left = Math.max(cut.left, left);
                    cut.right = Math.min(cut.right, right);
                    cut.top = Math.max(cut.top, top);
                    cut.bottom = Math.min(cut.bottom, bottom);
                }
                return cut;
            };
            const top = parseFloat(
                getComputedStyle(document.documentElement).getPropertyValue("--inset-top"),
            );
            const found = [];
            for (const bar of document.querySelectorAll(bars.join())) {
                if (!bar.checkVisibility() || bar.closest("[inert]")) continue;
                const walk = document.createTreeWalker(bar, NodeFilter.SHOW_TEXT);
                const words = [];
                while (walk.nextNode()) {
                    const node = walk.currentNode;
                    if (!node.data.trim() || !node.parentElement.checkVisibility()) continue;
                    words.push({ text: node.data.trim(), ...box(node) });
                }
                for (const field of bar.querySelectorAll("input")) {
                    if (!field.checkVisibility()) continue;
                    words.push({ text: "the field", ...field.getBoundingClientRect().toJSON() });
                }
                for (const [at, one] of words.entries()) {
                    if (one.left < -1 || one.right > innerWidth + 1) {
                        found.push(`"${one.text}" leaves the screen`);
                    }
                    if (one.top < (top || 0) - 1) found.push(`"${one.text}" is under the clock`);
                    for (const two of words.slice(at + 1)) {
                        const wide = Math.min(one.right, two.right) - Math.max(one.left, two.left);
                        const high = Math.min(one.bottom, two.bottom) - Math.max(one.top, two.top);
                        if (wide > 1 && high > 3) found.push(`"${one.text}" over "${two.text}"`);
                    }
                }
            }
            return found;
        }, LargeTextFlow.BARS);
    }
}
