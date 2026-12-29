// A folder that is marked shows as one card and one page. Folders that nobody marked do not.
export class SetFlow {
    name = "a folder as one artifact";

    static SET = "Tools/Icons";
    static GROUPS = ["Digging", "Cutting", "Watering"];
    static NAMES = ["spade", "fork", "rake", "hoe"];
    static LOOSE = ["beans", "kale", "leeks", "peas"];
    static FILTER = "Filter by name or folder";

    screen(s) {
        return s.page.locator(".screen:not([hidden])");
    }

    cards(s) {
        return this.screen(s).locator(".artifact-card");
    }

    card(s) {
        return s.page.getByRole("button", { name: "Icons, set of 13 files" });
    }

    tiles(s) {
        return this.screen(s).locator("[data-set-tile]");
    }

    async filter(s, words) {
        await this.screen(s).getByPlaceholder(SetFlow.FILTER).fill(words);
    }

    // A flow before this one can leave the library at a folder.
    async allFolders(s) {
        const button = this.screen(s).locator("button.place");
        if ((await button.innerText()).includes("All folders")) return;
        await button.click();
        await s.page.getByRole("menuitemcheckbox", { name: /^All folders/ }).click();
    }

    async count(s, words, wanted) {
        await this.filter(s, words);
        await s.until(`${wanted} cards for ${words}`, async () => {
            return (await this.cards(s).count()) === wanted;
        });
    }

    icon(at) {
        const colors = ["#93c39a", "#e6c07a", "#86b8c4", "#d99a9a"];
        return (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">' +
            `<circle cx="32" cy="32" r="${14 + at}" fill="none" stroke="${colors[at % 4]}" ` +
            'stroke-width="5"/></svg>\n'
        );
    }

    files(s) {
        s.write(
            "garden",
            `${SetFlow.SET}/overview.html`,
            "<!doctype html><title>Garden icons</title>" +
                "<body style='background:#171a19;color:#e6e4dc;font:28px sans-serif'>" +
                "<p>Garden icons</p><p>Digging, cutting and watering</p>\n",
        );
        SetFlow.GROUPS.forEach((group, row) => {
            SetFlow.NAMES.forEach((name, at) => {
                const file = `${SetFlow.SET}/${group}/${name}-${row + 1}.svg`;
                s.write("garden", file, this.icon(row * 4 + at));
            });
        });
        for (const name of SetFlow.LOOSE) {
            s.write(
                "garden",
                `Seeds/Packets/${name}.html`,
                `<!doctype html><title>${name}</title><p>Sow ${name} in April.</p>\n`,
            );
        }
    }

    async run(s) {
        this.files(s);
        await s.page.waitForTimeout(1000);
        await s.useRepo("garden");
        // With one notebook in view the folders have their button.
        await s.notebook("shed", false);
        await s.view("Artifacts");
        await this.allFolders(s);
        await this.count(s, "Tools/", 13);
        await this.count(s, "Packets", 4);
        await this.filter(s, "");
        await s.shot("set-before");

        await s.menu(await s.row(SetFlow.SET), "Show as one artifact");
        await this.count(s, "Tools/", 1);
        await this.count(s, "Packets", 4);
        await this.filter(s, "Icons");
        await this.card(s).waitFor();
        await this.filter(s, "");
        // The picture shows the real preview of the cover, not the drawing that stands in for it.
        await this.card(s).locator("img").waitFor({ timeout: 60_000 });
        await s.shot("set-card");

        // A file of the set finds the set, and its tile is marked.
        await this.count(s, "rake-2", 1);
        await this.card(s).click();
        await s.until("13 tiles", async () => (await this.tiles(s).count()) === 13);
        await s.page.getByRole("heading", { level: 1, name: "Icons" }).waitFor();
        for (const group of SetFlow.GROUPS) {
            await s.page.getByRole("group", { name: `${group}, 4 files` }).waitFor();
        }
        await s.until("one marked tile", async () => {
            return (await this.screen(s).locator("[data-match]").count()) === 1;
        });
        await s.page.waitForTimeout(1500);
        await s.shot("set-page");

        await this.tiles(s).nth(1).click();
        const place = this.screen(s).locator(".steps .count");
        await s.until("the first icon", async () => (await place.innerText()) === "2 of 13");
        await s.page.getByRole("button", { name: "Next", exact: true }).click();
        await s.until("the next icon", async () => (await place.innerText()) === "3 of 13");
        await s.page.keyboard.press("ArrowRight");
        await s.until("the one after", async () => (await place.innerText()) === "4 of 13");
        await s.page.waitForTimeout(500);
        await s.shot("set-file");
        await s.page.getByRole("button", { name: "Back", exact: true }).click();
        await s.until("the set again", async () => (await this.tiles(s).count()) === 13);

        await s.size([390, 844]);
        await s.page.waitForTimeout(1000);
        const box = await this.tiles(s).first().boundingBox();
        s.check(box.width >= 88, `a tile is ${box.width} px wide on a phone`);
        await s.shot("set-phone");
        await s.size(null);

        await this.screen(s).getByRole("button", { name: "More for Icons" }).click();
        await s.page.getByRole("menuitem", { name: "Show the files one by one" }).click();
        await s.page.getByText("This folder is no longer shown as one artifact.").waitFor();
        await s.page.getByRole("button", { name: "Open the library" }).click();
        await this.count(s, "", 13);
    }
}
