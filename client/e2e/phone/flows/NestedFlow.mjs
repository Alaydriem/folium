// Folders inside folders, deeper than the list of a phone steps in. A corner in the arrow then says
// that a row is still inside another one, and it lies over no other part of the row.
export class NestedFlow {
    name = "deep folders";

    static FOLDERS = ["Plants", "Herbs", "Kitchen", "Window", "Pots", "Clay", "Small"];

    async run(w) {
        const page = await w.phone.page();
        const { FOLDERS } = NestedFlow;
        for (const [at, name] of FOLDERS.entries()) {
            const folder = FOLDERS.slice(0, at).join("/") || null;
            await page.invoke("create_folder", { repo_id: w.repo.id, folder, name });
        }
        const folder = FOLDERS.join("/");
        await page.invoke("create_note", { repo_id: w.repo.id, folder, name: "Basil and thyme" });
        await page.press("Files");
        for (const [at, name] of FOLDERS.entries()) {
            const next = FOLDERS[at + 1] ?? "Basil and thyme";
            const there = () =>
                this.rows(page).then((rows) => rows.some((one) => one.name === next));
            await page.until(`the row ${name}`, async () =>
                (await this.rows(page)).some((one) => one.name === name),
            );
            if (!(await there())) await page.press(name);
            await page.until(`the row ${next}`, there);
        }
        await w.sleep(500);
        w.picture("deep folders");
        const rows = await this.rows(page);
        w.say(rows.map(({ name, level, signs }) => `${name} ${level}/${signs}`).join(", "));
        for (const { name, level, signs, over } of rows) {
            w.check(
                signs === (level > 6 ? 1 : 0),
                `${name} at level ${level} has ${signs} corners`,
            );
            w.check(!over, `the arrow of ${name} lies over its row`);
        }
        w.check(
            rows.some(({ level }) => level > 7),
            "no row is deep enough",
        );
        w.sound();
    }

    rows(page) {
        return page.evaluate(() =>
            [...document.querySelectorAll("section.files [role=treeitem]")].map((row) => {
                const signs = [...row.querySelectorAll(".deeper")].filter((one) =>
                    one.checkVisibility(),
                );
                const sign = signs[0]?.querySelector("svg").getBoundingClientRect();
                const icon = row.querySelector(":scope > svg")?.getBoundingClientRect();
                return {
                    name: row.querySelector(".label").innerText.trim(),
                    level: Number(row.getAttribute("aria-level")),
                    signs: signs.length,
                    over: !!sign && !!icon && sign.right > icon.left,
                };
            }),
        );
    }
}
