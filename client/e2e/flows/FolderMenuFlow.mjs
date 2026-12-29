export class FolderMenuFlow {
    name = "folder menu with steps";

    // Six folders deep, so that a long place and the last steps of a phone show.
    static PAGES = [
        "Allotment/plan.html",
        "Allotment/Garden/rain.html",
        "Allotment/Garden/Raised beds/map.html",
        "Allotment/Garden/Raised beds/North bed/soil.html",
        "Allotment/Garden/Raised beds/North bed/Herbs/mint.html",
        "Allotment/Garden/Raised beds/North bed/Herbs/Spring sowing/dates.html",
        "Allotment/Garden/Seasons/autumn.html",
        "Allotment/Kitchen/jam.html",
    ];

    button(s, label) {
        return s.page.locator(".screen:not([hidden]) .pick").filter({ hasText: label });
    }

    async shoot(s, label, name) {
        await this.button(s, label).click();
        const open = s.page.getByRole("menuitemcheckbox", { name: /^North bed,/ });
        await open.waitFor();
        await s.page.waitForTimeout(400);
        const seen = await open.evaluate((row) => {
            const box = row.getBoundingClientRect();
            return box.top >= 0 && box.bottom <= window.innerHeight;
        });
        s.check(seen, `the open folder is out of sight in ${name}`);
        await s.shot(name);
        await s.page.keyboard.press("Escape");
    }

    async run(s) {
        for (const page of FolderMenuFlow.PAGES) {
            s.write("garden", page, "<!doctype html><title>Page</title><p>Beans</p>\n");
        }
        await s.page.waitForTimeout(1000);
        await s.useRepo("garden");
        // The button of the folders stands in the view of one notebook only.
        await s.notebook("shed", false);
        await s.view("Artifacts");
        // The menu counts the pages that are listed when it opens.
        await s.page.locator(".screen:not([hidden])").getByText("soil", { exact: true }).waitFor();
        await this.button(s, "All folders").click();
        await s.page.getByRole("menuitemcheckbox", { name: /^North bed,/ }).click();
        const place = "… / Raised beds / North bed";
        await this.button(s, place).waitFor();
        await this.shoot(s, place, "folder-menu");
        await s.size([390, 844]);
        await s.page.waitForTimeout(400);
        // A narrow screen shows the last folder alone, and the button is still read with its
        // whole place.
        const spoken = "Allotment / Garden / Raised beds / North bed";
        const button = s.page.locator(`.screen:not([hidden]) .pick[aria-label="${spoken}"]`);
        const box = await button.boundingBox();
        s.check(box.x + box.width <= 390, `the folder button ends at ${box.x + box.width} px`);
        const seen = await button.innerText();
        s.check(seen.trim() === "North bed", `the folder button shows ${seen}`);
        await s.shot("folder-button-phone");
        await this.shoot(s, "North bed", "folder-menu-phone");
        await s.size(null);
    }
}
