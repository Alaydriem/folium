import { spawnSync } from "node:child_process";
import fs from "node:fs";

export class PhoneBarFlow {
    name = "title bar of a phone";

    static NOTE = "Garden/Beds/Water plan.md";
    static COVERED = "Garden/Covered.md";
    static EDGE = 26;

    static text() {
        const part = (heading, words) => [
            heading,
            "",
            ...Array.from({ length: 5 }, (_, at) => [`${words}, day ${at + 1}.`, ""]).flat(),
        ];
        return [
            ...part("## Sowing", "Seeds go into the trays"),
            ...part("### Tomatoes", "The tomato rows want a deep soak twice a week"),
            ...part("## Watering", "Let the rain barrel do most of the work"),
            ...part("### When it is dry", "Water the young plants first and the old ones last"),
            ...part("### The barrel", "Measure the barrel on Sunday"),
            ...part("## Harvest", "Baskets come in"),
        ].join("\n");
    }

    async picture(s) {
        const bytes = await s.page.evaluate(async () => {
            const canvas = document.createElement("canvas");
            canvas.width = 390;
            canvas.height = 200;
            const context = canvas.getContext("2d");
            context.fillStyle = "#4a8";
            context.fillRect(0, 0, 390, 200);
            const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
            return [...new Uint8Array(await blob.arrayBuffer())];
        });
        return Buffer.from(bytes);
    }

    bar(s) {
        return s.page.locator(".bar:visible header").first();
    }

    // Every text in sight that comes closer to a side of the window than the edge of a page.
    close(s) {
        return s.page.evaluate((edge) => {
            const found = [];
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                const of = node.parentElement;
                if (!node.textContent.trim() || !of.checkVisibility({ visibilityProperty: true })) {
                    continue;
                }
                // Words for a screen reader only, and lines that scroll sideways.
                let out = of.clientWidth === 1;
                const range = document.createRange();
                range.selectNodeContents(node);
                for (const rect of range.getClientRects()) {
                    let { left, right } = rect;
                    for (let one = of; one; one = one.parentElement) {
                        const { overflowX } = getComputedStyle(one);
                        if (overflowX === "visible") continue;
                        const box = one.getBoundingClientRect();
                        if (overflowX !== "hidden" && one.scrollWidth > one.clientWidth) out = true;
                        left = Math.max(left, box.left);
                        right = Math.min(right, box.right);
                    }
                    const y = rect.top + rect.height / 2;
                    if (out || right <= left || y < 0 || y > innerHeight) continue;
                    const hit = document.elementFromPoint((left + right) / 2, y);
                    if (!hit || (!of.contains(hit) && !hit.contains(of))) continue;
                    if (left < edge - 0.5 || right > innerWidth - edge + 0.5) {
                        found.push(
                            `"${node.textContent.trim().slice(0, 30)}" ${Math.round(left)} to ` +
                                `${Math.round(right)}`,
                        );
                    }
                }
            }
            return found;
        }, PhoneBarFlow.EDGE);
    }

    async measure(s, page, near) {
        await s.page.waitForTimeout(500);
        const found = await this.close(s);
        if (found.length) near.push(`${page}: ${found.join(", ")}`);
    }

    // The list of the notebooks, at its start, where its title is.
    async home(s) {
        const home = s.page.locator("section.files:visible");
        for (let tries = 0; tries < 8 && (await home.count()) === 0; tries++) {
            const back = s.page.getByRole("button", { name: "Back" }).locator("visible=true");
            // The pages of the dock have no Back arrow.
            if (await back.count()) await back.first().click();
            else await this.dock(s, "Files").click();
            await s.page.waitForTimeout(300);
        }
        await home.waitFor();
        await home.locator("[data-scroller]").evaluate((list) => (list.scrollTop = 0));
    }

    // A notebook and its folders open in place, and their lines then stay at the top.
    async folders(s, near) {
        // Enough notes that the list can scroll the folders out under the lines.
        const more = Array.from({ length: 16 }, (_, at) => `Garden/Beds/Row ${at + 10}.md`);
        for (const note of more) s.write("garden", note, "A made-up row.\n");

        const files = s.page.locator("section.files:visible");
        const notebook = files.locator("[data-notebook]", { hasText: "garden" });
        if ((await notebook.getAttribute("aria-expanded")) !== "true") await notebook.click();
        const tree = files.getByRole("tree", { name: "Files of garden" });
        await tree.waitFor();
        await this.measure(s, "notebook", near);
        for (const folder of ["Garden", "Garden/Beds"]) {
            const row = await s.drawn(tree, folder);
            if ((await row.getAttribute("aria-expanded")) === "true") continue;
            await row.evaluate((one) => one.scrollIntoView({ block: "center" }));
            await row.click();
        }

        // A folder with many files opens short.
        const rest = files.getByRole("treeitem", { name: /^Show \d+ more$/ });
        if (await rest.count()) {
            await rest.first().evaluate((one) => one.scrollIntoView({ block: "center" }));
            await rest.first().click();
        }
        // The first file of the folder comes right below the lines, which are 110 px high.
        await s.until("the lines of the folder", async () => {
            await tree
                .locator('[data-path^="Garden/Beds/"]')
                .first()
                .evaluate((row) => {
                    const list = row.closest("[data-scroller]");
                    const from = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
                    list.scrollTop += from - 108;
                });
            return (await files.getByRole("button", { name: "Close Beds" }).count()) > 0;
        });
        const path = files.getByRole("navigation", { name: "Path" });
        await path.getByRole("button", { name: "Garden", exact: true }).waitFor();
        await s.shot("phone-folder");
        await this.measure(s, "folder", near);

        for (const note of more) fs.rmSync(s.file("garden", note));
    }

    // The screen of the sync, which the reason under the name of a notebook leads to. A server
    // that is not there gives the reason.
    async sync(s, near) {
        // With no name, the app would open the sync screen by itself to ask for one.
        const app = await s.app.invoke("get_app_settings");
        await s.app.invoke("set_app_settings", {
            settings: { ...app, author_name: "E2E", author_email: "e2e@example.invalid" },
        });
        const all = await s.app.invoke("list_repos");
        const repo = all.find((one) => one.name === "garden");
        const git = (...args) => spawnSync("git", ["-C", repo.root, ...args], { encoding: "utf8" });
        const added = git("remote", "add", "origin", s.folder("no-server.git")).status === 0;
        await s.syncOn("garden", true);
        await s.app.invoke("sync_now", { repo_id: repo.id }).catch(() => {});

        await this.dock(s, "Files").click();
        await this.home(s);
        const files = s.page.locator("section.files:visible");
        const block = files.locator("[data-block]", {
            has: s.page.locator("[data-notebook]", { hasText: "garden" }),
        });
        await block.locator("button.said").click({ timeout: 30000 });
        await this.measure(s, "sync", near);
        await s.page.getByRole("button", { name: "Sync history" }).locator("visible=true").click();
        await this.measure(s, "history", near);

        await s.app.invoke("update_repo", {
            repo_id: repo.id,
            name: repo.name,
            settings: repo.settings,
        });
        if (added) git("remote", "remove", "origin");
    }

    dock(s, name) {
        return s.page.getByRole("navigation", { name: "Folium" }).getByRole("button", { name });
    }

    async run(s) {
        const near = [];
        s.write("garden", PhoneBarFlow.NOTE, `${PhoneBarFlow.text()}\n`);
        s.write("garden", PhoneBarFlow.COVERED, "A note with a picture over it.\n");
        s.write("garden", "Pictures/bed.png", await this.picture(s));
        s.write("garden", "Inbox/Beans.md", "Set up the poles for the climbing beans.\n");
        await s.page.waitForTimeout(1000);
        await s.useRepo("garden");
        await s.menu(await s.row(PhoneBarFlow.COVERED), "Choose a cover");
        await s.page
            .getByRole("dialog", { name: "Choose a cover" })
            .getByRole("button", { name: "bed.png", exact: true })
            .click();
        await s.openNote("garden", PhoneBarFlow.NOTE);
        await s.size([390, 844]);

        const bar = this.bar(s);
        await s.until("the folder under the name", async () =>
            (await bar.innerText()).includes("Garden / Beds"),
        );
        const { height } = await bar.boundingBox();
        s.check(height === 60, `the bar is ${height} high`);
        for (const button of await bar.getByRole("button").all()) {
            const box = await button.boundingBox();
            s.check(
                box.width >= 48 && box.height >= 48,
                `a button is ${box.width} by ${box.height}`,
            );
        }
        await s.shot("phone-top");
        await this.measure(s, "note", near);

        await s.page
            .locator(".note-page .scroll:visible")
            .evaluate((part) => (part.scrollTop = part.scrollHeight / 3));
        await s.until("a heading under the name", async () =>
            /Tomatoes|Watering|When it is dry/.test(await bar.innerText()),
        );
        await s.shot("phone-scrolled");

        await bar.getByRole("button", { name: "Headings of Water plan" }).click();
        const sheet = s.page.getByRole("dialog", { name: "Water plan" });
        await sheet.waitFor();
        await s.page.waitForTimeout(400);
        await s.shot("phone-headings");
        await sheet.getByRole("button", { name: "When it is dry" }).click();
        await s.until("the heading under the bar", async () => {
            const line = await s
                .editor()
                .getByText("When it is dry", { exact: true })
                .boundingBox();
            const under = await bar.boundingBox();
            const top = under.y + under.height;
            return line.y >= top - 4 && line.y < top + 200;
        });
        const typing = await s.page.evaluate(() => !!document.activeElement.closest(".cm-content"));
        s.check(!typing, "a tap on a heading put the focus in the text");

        await this.home(s);
        await this.measure(s, "files", near);
        await this.folders(s, near);

        await this.dock(s, "Inbox").click();
        await this.measure(s, "inbox", near);
        await this.dock(s, "Artifacts").click();
        await s.page.locator(".screen:not([hidden]) button.card").first().waitFor();
        await this.measure(s, "artifacts", near);
        await s.page.getByRole("button", { name: "Search" }).locator("visible=true").click();
        await s.page.getByPlaceholder("Search notes and artifacts").fill("water");
        await this.measure(s, "search", near);
        await s.page.keyboard.press("Escape");

        await this.sync(s, near);
        await this.home(s);
        await s.page
            .locator("section.files:visible")
            .getByRole("button", { name: "Settings", exact: true })
            .click();
        await this.measure(s, "repos", near);
        await s.page
            .getByRole("button", { name: "Clone a notebook" })
            .locator("visible=true")
            .click();
        const clone = s.page.getByRole("heading", { name: "Clone a notebook" });
        await clone.waitFor();
        await this.measure(s, "clone", near);
        await s.page.getByRole("button", { name: "Cancel" }).locator("visible=true").click();
        await clone.waitFor({ state: "hidden" });

        await s.size(null);
        await s.openNote("garden", PhoneBarFlow.COVERED);
        await s.size([390, 844]);
        const cover = s.page.locator(
            ".screen:not([hidden]) .note-page.with-cover .cover:not(.fade)",
        );
        await cover.waitFor();
        await s.page.waitForTimeout(500);
        const under = await bar.boundingBox();
        const picture = await cover.boundingBox();
        s.check(picture.y >= under.y + under.height - 1, "the cover starts under the bar");
        await s.shot("phone-cover");
        await s.size(null);
        s.check(near.length === 0, `text near an edge: ${near.join("; ")}`);
    }
}
