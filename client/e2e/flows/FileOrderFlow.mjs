import fs from "node:fs";

export class FileOrderFlow {
    name = "order of the files";

    // The rows of the folder, from the top.
    async rows(s) {
        const found = s.page
            .getByRole("tree", { name: "Files" })
            .locator('[data-path^="Order/"]:visible');
        return found.evaluateAll((all) =>
            all
                .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
                .map((one) => one.dataset.path.slice("Order/".length)),
        );
    }

    async shows(s, what, wanted) {
        await s.until(what, async () => (await this.rows(s)).join() === wanted.join());
    }

    async choose(s, choice) {
        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        const box = s.page.getByRole("combobox", { name: "Order of files" });
        await box.scrollIntoViewIfNeeded();
        await box.selectOption({ label: choice });
    }

    async run(s) {
        // From the oldest to the newest.
        const names = ["Zinnia.md", "Row 10.md", "row 2.md", "Émile.md", "Row 2 b.md"];
        names.forEach((name, at) => {
            s.write("garden", `Order/${name}`, `# ${name}\n`);
            const when = new Date(Date.now() - (names.length - at) * 3600_000);
            fs.utimesSync(s.file("garden", `Order/${name}`), when, when);
        });
        s.write("garden", "Order/Wheel/Hub.md", "# Hub\n");
        await s.useRepo("garden");
        await s.row("Order/Zinnia.md");
        const byName = ["Wheel", "Émile.md", "row 2.md", "Row 2 b.md", "Row 10.md", "Zinnia.md"];
        await this.shows(s, "the files by name", byName);
        await this.choose(s, "Last changed");
        await this.shows(s, "the newest first", ["Wheel", ...[...names].reverse()]);
        await s.shot("order-setting");
        await s.restart();
        await s.row("Order/Zinnia.md");
        await this.shows(s, "the kept order", ["Wheel", ...[...names].reverse()]);
        await this.choose(s, "Name");
        await this.shows(s, "by name again", byName);
    }
}
